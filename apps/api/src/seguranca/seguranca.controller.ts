import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { PrismaService } from '../prisma/prisma.service';
import { SessoesService } from './sessoes.service';

@Controller('seguranca')
export class SegurancaController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessoes: SessoesService,
  ) {}

  /** Eventos de segurança do cliente (somente administradores). */
  @Get('eventos')
  @Perfis('ADMIN')
  eventos(@Usuario() u: UsuarioLogado, @Query('tipo') tipo?: string) {
    return this.prisma.eventoSeguranca.findMany({
      where: { clienteId: u.clienteId, tipo: tipo || undefined },
      orderBy: { criadoEm: 'desc' },
      take: 200,
      select: { id: true, tipo: true, ip: true, usuarioId: true, detalhes: true, criadoEm: true },
    });
  }

  /** Sessões abertas do próprio usuário. */
  @Get('sessoes')
  minhasSessoes(@Usuario() u: UsuarioLogado) {
    return this.prisma.sessao
      .findMany({
        where: { usuarioId: u.sub, revogadaEm: null, expiraEm: { gt: new Date() } },
        select: { id: true, criadoEm: true, expiraEm: true, ip: true, userAgent: true },
        orderBy: { criadoEm: 'desc' },
      })
      .then((l) => l.map((s) => ({ ...s, atual: s.id === u.sid })));
  }

  /** Encerra todas as sessões do usuário (ex.: celular perdido). */
  @Post('sessoes/encerrar-todas')
  @HttpCode(204)
  async encerrarTodas(@Usuario() u: UsuarioLogado) {
    await this.sessoes.encerrarTodas(u.sub);
  }

  /** Administrador encerra as sessões de um usuário do mesmo cliente. */
  @Post('usuarios/:id/encerrar-sessoes')
  @Perfis('ADMIN')
  @HttpCode(204)
  async encerrarDeUsuario(@Usuario() u: UsuarioLogado, @Param('id', new ParseUUIDPipe()) id: string) {
    const alvo = await this.prisma.usuario.findFirst({ where: { id, clienteId: u.clienteId }, select: { id: true } });
    if (alvo) await this.sessoes.encerrarTodas(alvo.id);
  }
}
