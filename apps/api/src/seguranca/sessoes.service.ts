import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Usuario } from '@prisma/client';
import { sha256, tokenAleatorio } from './cripto';
import { config } from './config';
import { Contexto, EventosSegurancaService } from './eventos.service';
import { PrismaService } from '../prisma/prisma.service';

export const ACESSO_MINUTOS = 15;
export const SESSAO_HORAS = 12;
export const JWT_EMISSOR = 'genck-ponto';
export const JWT_PUBLICO = 'genck-ponto-api';

export interface TokenAcesso {
  sub: string;
  sid: string;
  clienteId: string;
  perfil: Usuario['perfil'];
  colaboradorId: string | null;
  nome: string;
  /** true quando a sessão passou pelo MFA, ou quando o perfil não exige MFA. */
  mfa: boolean;
  /** Senha provisória: só libera a troca de senha até ela ser definida. */
  trocarSenha: boolean;
}

@Injectable()
export class SessoesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly eventos: EventosSegurancaService,
  ) {}

  exigeMfa(u: Pick<Usuario, 'perfil' | 'mfaAtivo'>) {
    return u.mfaAtivo || (config().MFA_OBRIGATORIO_GESTORES && u.perfil !== 'COLABORADOR');
  }

  /** Cria a sessão e devolve o token de acesso (curto) e o de renovação (vai só em cookie httpOnly). */
  async criar(u: Usuario, mfaVerificado: boolean, ctx: Contexto) {
    const renovacao = tokenAleatorio();
    const sessao = await this.prisma.sessao.create({
      data: {
        usuarioId: u.id,
        tokenHash: sha256(renovacao),
        mfaVerificado,
        expiraEm: new Date(Date.now() + SESSAO_HORAS * 3600_000),
        ip: ctx.ip,
        userAgent: ctx.userAgent?.slice(0, 300),
      },
    });
    return { renovacao, acesso: await this.tokenAcesso(u, sessao.id, mfaVerificado), expiraEm: sessao.expiraEm };
  }

  tokenAcesso(u: Usuario, sid: string, mfaVerificado: boolean) {
    const payload: TokenAcesso = {
      sub: u.id,
      sid,
      clienteId: u.clienteId,
      perfil: u.perfil,
      colaboradorId: u.colaboradorId,
      nome: u.nome,
      mfa: mfaVerificado || !this.exigeMfa(u),
      trocarSenha: u.trocarSenha,
    };
    return this.jwt.signAsync(payload, {
      expiresIn: `${ACESSO_MINUTOS}m`,
      issuer: JWT_EMISSOR,
      audience: JWT_PUBLICO,
      algorithm: 'HS256',
    });
  }

  /**
   * Troca o token de renovação por um novo (rotação). Se um token já usado aparecer de novo,
   * é sinal de roubo: todas as sessões do usuário são encerradas.
   */
  async renovar(renovacao: string, ctx: Contexto) {
    const sessao = await this.prisma.sessao.findUnique({ where: { tokenHash: sha256(renovacao) }, include: { usuario: true } });
    if (!sessao) throw new UnauthorizedException('Sessão inválida');
    if (sessao.revogadaEm) {
      await this.prisma.sessao.updateMany({ where: { usuarioId: sessao.usuarioId, revogadaEm: null }, data: { revogadaEm: new Date() } });
      await this.eventos.registrar('SESSAO_REUTILIZADA', ctx, { usuarioId: sessao.usuarioId, clienteId: sessao.usuario.clienteId });
      throw new UnauthorizedException('Sessão inválida');
    }
    if (sessao.expiraEm < new Date() || !sessao.usuario.ativo) throw new UnauthorizedException('Sessão expirada');

    const nova = tokenAleatorio();
    const ok = await this.prisma.sessao.updateMany({
      where: { id: sessao.id, revogadaEm: null, tokenHash: sessao.tokenHash },
      data: { revogadaEm: new Date() },
    });
    if (ok.count !== 1) throw new UnauthorizedException('Sessão inválida');
    const substituta = await this.prisma.sessao.create({
      data: {
        usuarioId: sessao.usuarioId,
        tokenHash: sha256(nova),
        mfaVerificado: sessao.mfaVerificado,
        expiraEm: sessao.expiraEm, // a renovação não estende o limite absoluto da sessão
        ip: ctx.ip,
        userAgent: ctx.userAgent?.slice(0, 300),
      },
    });
    return {
      renovacao: nova,
      acesso: await this.tokenAcesso(sessao.usuario, substituta.id, sessao.mfaVerificado),
      expiraEm: substituta.expiraEm,
      usuario: sessao.usuario,
    };
  }

  async encerrar(renovacao: string | undefined, sid: string | undefined) {
    const filtros = [renovacao ? { tokenHash: sha256(renovacao) } : null, sid ? { id: sid } : null].filter(Boolean) as object[];
    if (!filtros.length) return;
    await this.prisma.sessao.updateMany({ where: { OR: filtros, revogadaEm: null }, data: { revogadaEm: new Date() } });
  }

  async encerrarTodas(usuarioId: string) {
    await this.prisma.sessao.updateMany({ where: { usuarioId, revogadaEm: null }, data: { revogadaEm: new Date() } });
  }

  /** Checagem por requisição: a sessão do token ainda vale e o usuário segue ativo. */
  async sessaoValida(sid: string, usuarioId: string) {
    const s = await this.prisma.sessao.findFirst({
      where: { id: sid, usuarioId, revogadaEm: null, expiraEm: { gt: new Date() }, usuario: { ativo: true } },
      select: { id: true },
    });
    return !!s;
  }
}
