import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Throttle } from '@nestjs/throttler';
import { Usuario as UsuarioDb } from '@prisma/client';
import * as argon2 from 'argon2';
import type { CookieOptions, Request, Response } from 'express';
import { z } from 'zod';
import { contextoDe, PermitirSemMfa, PermitirSenhaProvisoria, Publico, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { config, producao } from '../seguranca/config';
import { cifrar, decifrar, sha256, tokenAleatorio } from '../seguranca/cripto';
import { EventosSegurancaService } from '../seguranca/eventos.service';
import { verificarOrigem } from '../seguranca/origem';
import { JWT_EMISSOR, JWT_PUBLICO, SessoesService } from '../seguranca/sessoes.service';
import { problemasDaSenha, SENHA_MAX } from '../seguranca/senha';
import { novoSegredoTotp, uriOtpauth, verificarTotp } from '../seguranca/totp';

/** Parâmetros Argon2id (recomendação OWASP: m=19 MiB, t=2, p=1). */
export const ARGON2 = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

const MAX_TENTATIVAS = 5;
const BLOQUEIO_MINUTOS = 15;
const COOKIE = 'gp_rt';
const MSG_LOGIN = 'E-mail ou senha incorretos, ou acesso bloqueado temporariamente';

// Hash fictício: mantém o tempo de resposta igual quando o e-mail não existe (evita descobrir contas).
let hashFicticio: Promise<string> | null = null;
const obterHashFicticio = () => (hashFicticio ??= argon2.hash(tokenAleatorio(), ARGON2));

const LoginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Digite um e-mail válido').max(254)),
  senha: z.string().min(1, 'Campo obrigatório').max(256),
});
const MfaSchema = z.object({ desafio: z.string().min(10).max(2000), codigo: z.string().trim().min(6).max(20) });
const TrocaSenhaSchema = z.object({ senhaAtual: z.string().min(1, 'Campo obrigatório').max(256), novaSenha: z.string().min(1, 'Campo obrigatório').max(SENHA_MAX + 1) });
const CodigoSchema = z.object({ codigo: z.string().trim().regex(/^\d{6}$/, 'Código de 6 dígitos') });

const cookieOpcoes = (expira?: Date): CookieOptions => ({
  httpOnly: true,
  secure: producao(),
  sameSite: 'strict',
  path: '/api/auth',
  expires: expira,
});

@Controller('auth')
export class AuthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly sessoes: SessoesService,
    private readonly eventos: EventosSegurancaService,
  ) {}

  @Publico()
  @Throttle({ default: { limit: Number(process.env.LIMITE_LOGIN_POR_MINUTO ?? 5), ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  async login(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body(new ZodPipe(LoginSchema)) dados: z.infer<typeof LoginSchema>) {
    const ctx = contextoDe(req);
    const usuario = await this.prisma.usuario.findUnique({ where: { email: dados.email } });
    const bloqueado = !!usuario?.bloqueadoAte && usuario.bloqueadoAte > new Date();
    const senhaOk = await argon2.verify(usuario?.senhaHash ?? (await obterHashFicticio()), dados.senha);

    if (!usuario || !usuario.ativo || bloqueado || !senhaOk) {
      if (usuario && !bloqueado && !senhaOk) await this.registrarFalha(usuario, ctx);
      else await this.eventos.registrar('LOGIN_FALHOU', ctx, { usuarioId: usuario?.id, clienteId: usuario?.clienteId, detalhes: { motivo: !usuario ? 'usuario_inexistente' : bloqueado ? 'bloqueado' : 'inativo' } });
      throw new UnauthorizedException(MSG_LOGIN);
    }

    await this.prisma.usuario.update({ where: { id: usuario.id }, data: { tentativasFalhas: 0, bloqueadoAte: null } });

    if (usuario.mfaAtivo) {
      const desafio = await this.jwt.signAsync({ sub: usuario.id, tipo: 'mfa' }, { expiresIn: '5m', issuer: JWT_EMISSOR, audience: 'genck-ponto-mfa', algorithm: 'HS256' });
      await this.eventos.registrar('LOGIN_OK', ctx, { usuarioId: usuario.id, clienteId: usuario.clienteId, detalhes: { etapa: 'senha' } });
      return { mfaNecessario: true, desafio };
    }
    return this.concluirLogin(usuario, false, ctx, res);
  }

  @Publico()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('mfa/verificar')
  @HttpCode(200)
  async verificarMfa(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body(new ZodPipe(MfaSchema)) dados: z.infer<typeof MfaSchema>) {
    const ctx = contextoDe(req);
    let sub: string;
    try {
      ({ sub } = await this.jwt.verifyAsync<{ sub: string; tipo: string }>(dados.desafio, { algorithms: ['HS256'], issuer: JWT_EMISSOR, audience: 'genck-ponto-mfa' }));
    } catch {
      throw new UnauthorizedException('Verificação expirada. Entre novamente.');
    }
    const usuario = await this.prisma.usuario.findUnique({ where: { id: sub } });
    if (!usuario?.ativo || !usuario.mfaAtivo || !usuario.mfaSegredoCifrado || (usuario.bloqueadoAte && usuario.bloqueadoAte > new Date())) {
      throw new UnauthorizedException(MSG_LOGIN);
    }

    const codigo = dados.codigo.replace(/\s|-/g, '');
    const passo = verificarTotp(decifrar(usuario.mfaSegredoCifrado), codigo, usuario.mfaUltimoPasso);
    if (passo !== null) {
      await this.prisma.usuario.update({ where: { id: usuario.id }, data: { mfaUltimoPasso: passo } });
      return this.concluirLogin(usuario, true, ctx, res);
    }
    // Código de recuperação (uso único)
    const h = sha256(codigo.toUpperCase());
    if (usuario.mfaCodigosRecuperacao.includes(h)) {
      await this.prisma.usuario.update({ where: { id: usuario.id }, data: { mfaCodigosRecuperacao: usuario.mfaCodigosRecuperacao.filter((x) => x !== h) } });
      await this.eventos.registrar('MFA_CODIGO_RECUPERACAO_USADO', ctx, { usuarioId: usuario.id, clienteId: usuario.clienteId, detalhes: { restantes: usuario.mfaCodigosRecuperacao.length - 1 } });
      return this.concluirLogin(usuario, true, ctx, res);
    }
    await this.registrarFalha(usuario, ctx, 'MFA_FALHOU');
    throw new UnauthorizedException('Código inválido');
  }

  /** Renova o token de acesso usando o cookie httpOnly. Protegido contra CSRF por SameSite=Strict, cabeçalho próprio e checagem de origem. */
  @Publico()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('renovar')
  @HttpCode(200)
  async renovar(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.exigirMesmaOrigem(req);
    const token = req.cookies?.[COOKIE];
    if (!token) throw new UnauthorizedException('Sessão não encontrada');
    try {
      const r = await this.sessoes.renovar(token, contextoDe(req));
      res.cookie(COOKIE, r.renovacao, cookieOpcoes(r.expiraEm));
      return { token: r.acesso, usuario: this.publico(r.usuario) };
    } catch (e) {
      res.clearCookie(COOKIE, cookieOpcoes());
      throw e;
    }
  }

  @Publico()
  @Post('sair')
  @HttpCode(204)
  async sair(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.exigirMesmaOrigem(req);
    await this.sessoes.encerrar(req.cookies?.[COOKIE], undefined);
    res.clearCookie(COOKIE, cookieOpcoes());
    await this.eventos.registrar('SESSAO_ENCERRADA', contextoDe(req));
  }

  @Get('me')
  @PermitirSemMfa()
  @PermitirSenhaProvisoria()
  me(@Usuario() u: UsuarioLogado) {
    return { id: u.sub, nome: u.nome, perfil: u.perfil, colaboradorId: u.colaboradorId, mfa: u.mfa, trocarSenha: u.trocarSenha };
  }

  /**
   * Troca da própria senha. Exige a senha atual (erros contam para o bloqueio), aplica a política
   * de senha e encerra todas as outras sessões do usuário.
   */
  @Post('senha')
  @PermitirSemMfa()
  @PermitirSenhaProvisoria()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  async trocarSenha(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Usuario() u: UsuarioLogado, @Body(new ZodPipe(TrocaSenhaSchema)) dados: z.infer<typeof TrocaSenhaSchema>) {
    const ctx = contextoDe(req);
    const usuario = await this.prisma.usuario.findUniqueOrThrow({ where: { id: u.sub } });
    if (!(await argon2.verify(usuario.senhaHash, dados.senhaAtual))) {
      await this.registrarFalha(usuario, ctx);
      throw new UnauthorizedException('Senha atual incorreta');
    }
    const problemas = problemasDaSenha(dados.novaSenha, { email: usuario.email, nome: usuario.nome });
    if (dados.novaSenha === dados.senhaAtual) problemas.unshift('A senha nova precisa ser diferente da atual.');
    if (problemas.length) throw new BadRequestException({ mensagem: problemas[0], erros: problemas.map((mensagem) => ({ campo: 'novaSenha', mensagem })) });

    const sessaoAtual = await this.prisma.sessao.findUnique({ where: { id: u.sid }, select: { mfaVerificado: true } });
    const atualizado = await this.prisma.usuario.update({
      where: { id: u.sub },
      data: { senhaHash: await argon2.hash(dados.novaSenha, ARGON2), trocarSenha: false, senhaAlteradaEm: new Date(), tentativasFalhas: 0 },
    });
    await this.eventos.registrar('SENHA_ALTERADA', ctx, { usuarioId: u.sub, clienteId: u.clienteId, detalhes: { provisoria: usuario.trocarSenha } });
    // Quem tinha a senha antiga (ou um token roubado) perde o acesso. Esta aba recebe uma sessão nova.
    await this.sessoes.encerrarTodas(u.sub);
    return this.concluirLogin(atualizado, !!sessaoAtual?.mfaVerificado, ctx, res, false);
  }

  /** Passo 1 do MFA: gera um segredo novo (fica pendente até ser confirmado). */
  @Post('mfa/configurar')
  @PermitirSemMfa()
  @HttpCode(200)
  async configurarMfa(@Usuario() u: UsuarioLogado) {
    const usuario = await this.prisma.usuario.findUniqueOrThrow({ where: { id: u.sub } });
    // Quem já tem MFA ativo só reconfigura numa sessão que passou pelo MFA.
    if (usuario.mfaAtivo && !u.mfa) throw new ForbiddenException('Confirme o MFA atual antes de reconfigurar');
    const segredo = novoSegredoTotp();
    await this.prisma.usuario.update({ where: { id: u.sub }, data: { mfaSegredoCifrado: cifrar(segredo), mfaAtivo: false, mfaUltimoPasso: null } });
    return { segredo, uri: uriOtpauth(segredo, usuario.email) };
  }

  /** Passo 2 do MFA: confirma com um código do aplicativo e devolve os códigos de recuperação (mostrados uma única vez). */
  @Post('mfa/ativar')
  @PermitirSemMfa()
  @HttpCode(200)
  async ativarMfa(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Usuario() u: UsuarioLogado, @Body(new ZodPipe(CodigoSchema)) dados: z.infer<typeof CodigoSchema>) {
    const usuario = await this.prisma.usuario.findUniqueOrThrow({ where: { id: u.sub } });
    if (!usuario.mfaSegredoCifrado) throw new ForbiddenException('Gere o código QR primeiro');
    const passo = verificarTotp(decifrar(usuario.mfaSegredoCifrado), dados.codigo, null);
    if (passo === null) {
      await this.eventos.registrar('MFA_FALHOU', contextoDe(req), { usuarioId: u.sub, clienteId: u.clienteId, detalhes: { etapa: 'ativacao' } });
      throw new UnauthorizedException('Código inválido. Confira o horário do celular e tente de novo.');
    }
    const recuperacao = Array.from({ length: 8 }, () => tokenAleatorio(6).replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase().padEnd(8, '7'));
    const atualizado = await this.prisma.usuario.update({
      where: { id: u.sub },
      data: { mfaAtivo: true, mfaUltimoPasso: passo, mfaCodigosRecuperacao: recuperacao.map(sha256) },
    });
    await this.eventos.registrar('MFA_ATIVADO', contextoDe(req), { usuarioId: u.sub, clienteId: u.clienteId });
    // Encerra as outras sessões e abre uma nova, já verificada.
    await this.sessoes.encerrarTodas(u.sub);
    const sessao = await this.concluirLogin(atualizado, true, contextoDe(req), res, false);
    return { ...sessao, codigosRecuperacao: recuperacao };
  }

  private async concluirLogin(usuario: UsuarioDb, mfaVerificado: boolean, ctx: ReturnType<typeof contextoDe>, res: Response, registrar = true) {
    const s = await this.sessoes.criar(usuario, mfaVerificado, ctx);
    await this.prisma.usuario.update({ where: { id: usuario.id }, data: { ultimoLoginEm: new Date() } });
    if (registrar) await this.eventos.registrar(mfaVerificado ? 'MFA_OK' : 'LOGIN_OK', ctx, { usuarioId: usuario.id, clienteId: usuario.clienteId });
    res.cookie(COOKIE, s.renovacao, cookieOpcoes(s.expiraEm));
    return { token: s.acesso, usuario: this.publico(usuario) };
  }

  private async registrarFalha(usuario: UsuarioDb, ctx: ReturnType<typeof contextoDe>, tipo: 'LOGIN_FALHOU' | 'MFA_FALHOU' = 'LOGIN_FALHOU') {
    const tentativas = usuario.tentativasFalhas + 1;
    const bloquear = tentativas >= MAX_TENTATIVAS;
    await this.prisma.usuario.update({
      where: { id: usuario.id },
      data: { tentativasFalhas: bloquear ? 0 : tentativas, bloqueadoAte: bloquear ? new Date(Date.now() + BLOQUEIO_MINUTOS * 60_000) : undefined },
    });
    await this.eventos.registrar(tipo, ctx, { usuarioId: usuario.id, clienteId: usuario.clienteId, detalhes: { tentativas } });
    if (bloquear) await this.eventos.registrar('CONTA_BLOQUEADA', ctx, { usuarioId: usuario.id, clienteId: usuario.clienteId, detalhes: { minutos: BLOQUEIO_MINUTOS } });
  }

  private async exigirMesmaOrigem(req: Request) {
    if (!verificarOrigem(req, config().CORS_ORIGIN.split(','))) {
      await this.eventos.registrar('CSRF_BLOQUEADO', contextoDe(req), { detalhes: { origem: req.headers.origin ?? null } });
      throw new ForbiddenException('Requisição de origem não permitida');
    }
  }

  private publico(u: UsuarioDb) {
    return {
      id: u.id,
      nome: u.nome,
      email: u.email,
      perfil: u.perfil,
      colaboradorId: u.colaboradorId,
      mfaAtivo: u.mfaAtivo,
      mfaPendente: this.sessoes.exigeMfa(u) && !u.mfaAtivo,
      trocarSenha: u.trocarSenha,
    };
  }
}
