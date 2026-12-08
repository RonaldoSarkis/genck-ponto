import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Perfil, Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import type { Request } from 'express';
import { z } from 'zod';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { ARGON2 } from '../auth/auth.controller';
import { contextoDe, Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { EventosSegurancaService } from '../seguranca/eventos.service';
import { senhaProvisoria } from '../seguranca/senha';
import { SessoesService } from '../seguranca/sessoes.service';

const PERFIS = ['ADMIN', 'GESTOR', 'COLABORADOR'] as const;

const NovoUsuarioSchema = z
  .object({
    nome: z.string().trim().min(2, 'Informe o nome').max(120),
    email: z.string().trim().toLowerCase().pipe(z.email('Digite um e-mail válido').max(254)),
    perfil: z.enum(PERFIS),
    colaboradorId: z.string().uuid().nullish(),
  })
  .refine((d) => d.perfil !== 'COLABORADOR' || !!d.colaboradorId, { message: 'Escolha o colaborador deste acesso', path: ['colaboradorId'] });

const AlterarUsuarioSchema = z.object({
  nome: z.string().trim().min(2).max(120).optional(),
  perfil: z.enum(PERFIS).optional(),
  ativo: z.boolean().optional(),
  colaboradorId: z.string().uuid().nullish(),
});

const CAMPOS_PUBLICOS = {
  id: true,
  nome: true,
  email: true,
  perfil: true,
  ativo: true,
  mfaAtivo: true,
  trocarSenha: true,
  bloqueadoAte: true,
  ultimoLoginEm: true,
  senhaAlteradaEm: true,
  criadoEm: true,
  colaborador: { select: { id: true, nome: true } },
} satisfies Prisma.UsuarioSelect;

/**
 * Gestão de acessos. Só administradores, sempre numa sessão que passou pelo MFA.
 * Senhas nunca trafegam de volta: na criação e na redefinição é gerada uma senha provisória,
 * mostrada uma única vez, que obriga a troca no primeiro acesso.
 */
@Controller('usuarios')
@Perfis('ADMIN')
export class UsuariosController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly eventos: EventosSegurancaService,
    private readonly sessoes: SessoesService,
  ) {}

  @Get()
  async listar(@Usuario() u: UsuarioLogado) {
    const lista = await this.prisma.usuario.findMany({ where: { clienteId: u.clienteId }, select: CAMPOS_PUBLICOS, orderBy: { nome: 'asc' } });
    const agora = new Date();
    return lista.map(({ bloqueadoAte, ...r }) => ({ ...r, bloqueado: !!bloqueadoAte && bloqueadoAte > agora }));
  }

  @Post()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async criar(@Req() req: Request, @Usuario() u: UsuarioLogado, @Body(new ZodPipe(NovoUsuarioSchema)) dados: z.infer<typeof NovoUsuarioSchema>) {
    if (dados.colaboradorId) await this.garantirColaboradorLivre(u, dados.colaboradorId);
    const senha = senhaProvisoria();
    try {
      const criado = await this.prisma.usuario.create({
        data: {
          clienteId: u.clienteId,
          nome: dados.nome,
          email: dados.email,
          perfil: dados.perfil,
          colaboradorId: dados.colaboradorId ?? null,
          senhaHash: await argon2.hash(senha, ARGON2),
          trocarSenha: true,
        },
        select: CAMPOS_PUBLICOS,
      });
      await this.auditoria.registrar(u, 'criar', 'usuario', criado.id, { nome: criado.nome, perfil: criado.perfil });
      await this.eventos.registrar('USUARIO_CRIADO', contextoDe(req), { usuarioId: u.sub, clienteId: u.clienteId, detalhes: { alvo: criado.id, perfil: criado.perfil } });
      return { usuario: criado, senhaProvisoria: senha };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Este e-mail já tem acesso cadastrado');
      throw e;
    }
  }

  @Patch(':id')
  async alterar(
    @Req() req: Request,
    @Usuario() u: UsuarioLogado,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(AlterarUsuarioSchema)) dados: z.infer<typeof AlterarUsuarioSchema>,
  ) {
    const alvo = await this.obter(u, id);
    if (id === u.sub && ((dados.perfil && dados.perfil !== alvo.perfil) || dados.ativo === false)) {
      throw new ForbiddenException('Você não pode mudar o próprio perfil nem desativar o próprio acesso');
    }
    const perfilFinal: Perfil = dados.perfil ?? alvo.perfil;
    const colaboradorFinal = dados.colaboradorId === undefined ? alvo.colaboradorId : dados.colaboradorId;
    if (perfilFinal === 'COLABORADOR' && !colaboradorFinal) throw new BadRequestException('Acesso de colaborador precisa estar vinculado a um colaborador');
    if (dados.colaboradorId && dados.colaboradorId !== alvo.colaboradorId) await this.garantirColaboradorLivre(u, dados.colaboradorId);
    if (alvo.perfil === 'ADMIN' && alvo.ativo && (perfilFinal !== 'ADMIN' || dados.ativo === false)) await this.garantirOutroAdmin(u, id);

    const atualizado = await this.prisma.usuario.update({
      where: { id },
      data: { nome: dados.nome, perfil: dados.perfil, ativo: dados.ativo, colaboradorId: dados.colaboradorId },
      select: CAMPOS_PUBLICOS,
    });
    // Perfil e vínculo vão no token: quem mudou de permissão (ou foi desativado) entra de novo.
    const mudouPermissao = perfilFinal !== alvo.perfil || dados.ativo === false || colaboradorFinal !== alvo.colaboradorId;
    if (mudouPermissao) await this.sessoes.encerrarTodas(id);
    await this.auditoria.registrar(u, 'atualizar', 'usuario', id, dados);
    await this.eventos.registrar('USUARIO_ALTERADO', contextoDe(req), { usuarioId: u.sub, clienteId: u.clienteId, detalhes: { alvo: id, ...dados, sessoesEncerradas: mudouPermissao } });
    return atualizado;
  }

  @Post(':id/redefinir-senha')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async redefinirSenha(@Req() req: Request, @Usuario() u: UsuarioLogado, @Param('id', new ParseUUIDPipe()) id: string) {
    await this.obterOutro(u, id);
    const senha = senhaProvisoria();
    await this.prisma.usuario.update({
      where: { id },
      data: { senhaHash: await argon2.hash(senha, ARGON2), trocarSenha: true, tentativasFalhas: 0, bloqueadoAte: null },
    });
    await this.sessoes.encerrarTodas(id);
    await this.auditoria.registrar(u, 'redefinir_senha', 'usuario', id);
    await this.eventos.registrar('SENHA_REDEFINIDA', contextoDe(req), { usuarioId: u.sub, clienteId: u.clienteId, detalhes: { alvo: id } });
    return { senhaProvisoria: senha };
  }

  /** Para quem perdeu o celular e os códigos de recuperação: no próximo acesso, configura o MFA de novo. */
  @Post(':id/redefinir-mfa')
  @HttpCode(204)
  async redefinirMfa(@Req() req: Request, @Usuario() u: UsuarioLogado, @Param('id', new ParseUUIDPipe()) id: string) {
    await this.obterOutro(u, id);
    await this.prisma.usuario.update({
      where: { id },
      data: { mfaAtivo: false, mfaSegredoCifrado: null, mfaUltimoPasso: null, mfaCodigosRecuperacao: [] },
    });
    await this.sessoes.encerrarTodas(id);
    await this.auditoria.registrar(u, 'redefinir_mfa', 'usuario', id);
    await this.eventos.registrar('MFA_REDEFINIDO', contextoDe(req), { usuarioId: u.sub, clienteId: u.clienteId, detalhes: { alvo: id } });
  }

  @Post(':id/desbloquear')
  @HttpCode(204)
  async desbloquear(@Req() req: Request, @Usuario() u: UsuarioLogado, @Param('id', new ParseUUIDPipe()) id: string) {
    await this.obter(u, id);
    await this.prisma.usuario.update({ where: { id }, data: { tentativasFalhas: 0, bloqueadoAte: null } });
    await this.auditoria.registrar(u, 'desbloquear', 'usuario', id);
    await this.eventos.registrar('USUARIO_DESBLOQUEADO', contextoDe(req), { usuarioId: u.sub, clienteId: u.clienteId, detalhes: { alvo: id } });
  }

  private async obter(u: UsuarioLogado, id: string) {
    const alvo = await this.prisma.usuario.findFirst({ where: { id, clienteId: u.clienteId } });
    if (!alvo) throw new NotFoundException('Usuário não encontrado');
    return alvo;
  }

  /** Redefinições valem só para outras pessoas; para si mesmo, use "Minha conta". */
  private async obterOutro(u: UsuarioLogado, id: string) {
    if (id === u.sub) throw new ForbiddenException('Para a sua própria conta, use Minha conta');
    return this.obter(u, id);
  }

  private async garantirColaboradorLivre(u: UsuarioLogado, colaboradorId: string) {
    const c = await this.prisma.colaborador.findFirst({ where: { id: colaboradorId, empresa: { clienteId: u.clienteId } }, include: { usuario: { select: { id: true } } } });
    if (!c) throw new NotFoundException('Colaborador não encontrado');
    if (c.usuario) throw new ConflictException('Este colaborador já tem um acesso');
  }

  private async garantirOutroAdmin(u: UsuarioLogado, id: string) {
    const outros = await this.prisma.usuario.count({ where: { clienteId: u.clienteId, perfil: 'ADMIN', ativo: true, id: { not: id } } });
    if (!outros) throw new ForbiddenException('A empresa precisa de pelo menos um administrador ativo');
  }
}
