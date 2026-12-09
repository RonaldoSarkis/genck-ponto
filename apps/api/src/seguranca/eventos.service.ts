import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { sanitizar } from './sanitizar';

export type TipoEvento =
  | 'LOGIN_OK'
  | 'LOGIN_FALHOU'
  | 'CONTA_BLOQUEADA'
  | 'MFA_OK'
  | 'MFA_FALHOU'
  | 'MFA_ATIVADO'
  | 'MFA_CODIGO_RECUPERACAO_USADO'
  | 'SESSAO_RENOVADA'
  | 'SESSAO_ENCERRADA'
  | 'SESSAO_REUTILIZADA'
  | 'CSRF_BLOQUEADO'
  | 'ACESSO_NEGADO'
  | 'LIMITE_EXCEDIDO'
  | 'ALERTA_FORCA_BRUTA'
  | 'SENHA_ALTERADA'
  | 'SENHA_REDEFINIDA'
  | 'ASSINATURA_FALHOU'
  | 'MFA_REDEFINIDO'
  | 'USUARIO_CRIADO'
  | 'USUARIO_ALTERADO'
  | 'USUARIO_DESBLOQUEADO'
  | 'RECUPERACAO_SOLICITADA'
  | 'RECUPERACAO_CONCLUIDA'
  | 'RECUPERACAO_INVALIDA';

export interface Contexto {
  ip?: string;
  userAgent?: string;
}

/** Limites para alerta de possível ataque. */
const JANELA_MIN = 15;
const FALHAS_POR_IP_ALERTA = 20;

@Injectable()
export class EventosSegurancaService {
  private readonly log = new Logger('Seguranca');

  constructor(private readonly prisma: PrismaService) {}

  async registrar(
    tipo: TipoEvento,
    ctx: Contexto,
    extra: { clienteId?: string | null; usuarioId?: string | null; detalhes?: Record<string, unknown> } = {},
  ) {
    const detalhes = extra.detalhes ? (sanitizar(extra.detalhes) as Prisma.InputJsonValue) : undefined;
    // Log estruturado (JSON) para o coletor de logs; sem senha, token, CPF ou e-mail completo.
    const nivel = tipo.startsWith('ALERTA') || tipo === 'SESSAO_REUTILIZADA' ? 'warn' : 'log';
    this.log[nivel](JSON.stringify({ evento: tipo, ip: ctx.ip, usuarioId: extra.usuarioId, detalhes }));
    await this.prisma.eventoSeguranca.create({
      data: { tipo, ip: ctx.ip, userAgent: ctx.userAgent?.slice(0, 300), clienteId: extra.clienteId, usuarioId: extra.usuarioId, detalhes },
    });
    if (tipo === 'LOGIN_FALHOU' && ctx.ip) await this.verificarForcaBruta(ctx);
  }

  /** Gera alerta quando um mesmo IP acumula muitas falhas de login em pouco tempo. */
  private async verificarForcaBruta(ctx: Contexto) {
    const desde = new Date(Date.now() - JANELA_MIN * 60_000);
    const falhas = await this.prisma.eventoSeguranca.count({ where: { tipo: 'LOGIN_FALHOU', ip: ctx.ip, criadoEm: { gte: desde } } });
    if (falhas === FALHAS_POR_IP_ALERTA) {
      await this.registrar('ALERTA_FORCA_BRUTA', ctx, { detalhes: { falhas, janelaMinutos: JANELA_MIN } });
    }
  }
}
