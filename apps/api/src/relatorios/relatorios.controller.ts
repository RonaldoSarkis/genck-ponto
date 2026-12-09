import { Controller, Get, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { CartaoService } from '../cartao/cartao.service';
import { PrismaService } from '../prisma/prisma.service';

const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use AAAA-MM-DD');
const FiltroSchema = z
  .object({
    inicio: data,
    fim: data,
    empresaId: z.string().uuid().optional().or(z.literal('').transform(() => undefined)),
    colaboradorIds: z
      .string()
      .optional()
      .transform((s) => (s ? s.split(',').filter(Boolean) : undefined))
      .pipe(z.array(z.string().uuid()).max(500).optional()),
  })
  .refine((p) => p.inicio <= p.fim, 'Período inválido')
  .refine((p) => (Date.parse(p.fim) - Date.parse(p.inicio)) / 86_400_000 < 62, 'Período de no máximo 62 dias');

/** Limite de colaboradores por relatório, para proteger o servidor. */
const MAX_COLABORADORES = 500;

@Controller('relatorios')
@Perfis('ADMIN', 'GESTOR')
export class RelatoriosController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cartao: CartaoService,
  ) {}

  private async alvos(u: UsuarioLogado, f: z.infer<typeof FiltroSchema>) {
    return this.prisma.colaborador.findMany({
      where: {
        empresa: { clienteId: u.clienteId },
        empresaId: f.empresaId,
        id: f.colaboradorIds ? { in: f.colaboradorIds } : undefined,
        // quem estava contratado em algum momento do período
        admissao: { lte: new Date(`${f.fim}T00:00:00Z`) },
        OR: [{ demissao: null }, { demissao: { gte: new Date(`${f.inicio}T00:00:00Z`) } }],
      },
      orderBy: { nome: 'asc' },
      take: MAX_COLABORADORES,
      select: { id: true },
    });
  }

  /** Totais do período por colaborador: horas, extras, débitos, faltas, abonos e inconsistências. */
  @Get('resumo')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async resumo(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(FiltroSchema)) f: z.infer<typeof FiltroSchema>) {
    const linhas = [];
    for (const { id } of await this.alvos(u, f)) {
      const c = await this.cartao.gerar(u.clienteId, id, f.inicio, f.fim);
      linhas.push({ colaborador: c.colaborador, empresa: c.empresa.razaoSocial, totais: c.totais });
    }
    return { periodo: { inicio: f.inicio, fim: f.fim }, linhas };
  }

  /** Espelhos de ponto completos (para impressão ou PDF), de um ou vários colaboradores. */
  @Get('espelhos')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async espelhos(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(FiltroSchema)) f: z.infer<typeof FiltroSchema>) {
    const lista = [];
    for (const { id } of (await this.alvos(u, f)).slice(0, 100)) lista.push(await this.cartao.gerar(u.clienteId, id, f.inicio, f.fim));
    return lista;
  }
}
