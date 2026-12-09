import { Controller, Get, HttpCode, Injectable, Post } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { PrismaService } from '../prisma/prisma.service';

/** Máximo de destinatários por aviso (proteção contra envio em massa por engano). */
const MAX_DESTINATARIOS = 50;
/** Avisos guardados por usuário; os mais antigos saem. */
const MANTER = 100;

@Injectable()
export class NotificacoesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Só dentro do sistema: nenhum aviso vai por e-mail ou para serviço externo. */
  async avisar(usuarioIds: string[], aviso: { titulo: string; texto: string; link?: string }, db: Prisma.TransactionClient = this.prisma) {
    const ids = [...new Set(usuarioIds)].slice(0, MAX_DESTINATARIOS);
    if (!ids.length) return;
    await db.notificacao.createMany({ data: ids.map((usuarioId) => ({ usuarioId, ...aviso })) });
  }

  /** Gestores e administradores ativos do cliente, menos quem fez a ação. */
  async gestoresDo(clienteId: string, exceto?: string) {
    const lista = await this.prisma.usuario.findMany({
      where: { clienteId, ativo: true, perfil: { in: ['ADMIN', 'GESTOR'] }, ...(exceto ? { id: { not: exceto } } : {}) },
      select: { id: true },
      take: MAX_DESTINATARIOS,
    });
    return lista.map((u) => u.id);
  }
}

@Controller('notificacoes')
@Perfis('ADMIN', 'GESTOR', 'COLABORADOR')
export class NotificacoesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async listar(@Usuario() u: UsuarioLogado) {
    const [itens, naoLidas] = await Promise.all([
      this.prisma.notificacao.findMany({ where: { usuarioId: u.sub }, orderBy: { criadoEm: 'desc' }, take: 30 }),
      this.prisma.notificacao.count({ where: { usuarioId: u.sub, lidaEm: null } }),
    ]);
    return { itens, naoLidas };
  }

  @Post('lidas')
  @HttpCode(204)
  async marcarLidas(@Usuario() u: UsuarioLogado) {
    await this.prisma.notificacao.updateMany({ where: { usuarioId: u.sub, lidaEm: null }, data: { lidaEm: new Date() } });
    // Limpeza: mantém só os avisos mais recentes de cada usuário.
    const antigos = await this.prisma.notificacao.findMany({ where: { usuarioId: u.sub }, orderBy: { criadoEm: 'desc' }, skip: MANTER, select: { id: true } });
    if (antigos.length) await this.prisma.notificacao.deleteMany({ where: { id: { in: antigos.map((a) => a.id) } } });
  }
}
