import { Body, Controller, Get, Post } from '@nestjs/common';
import { z } from 'zod';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use o formato HH:mm');

const HorarioSchema = z.object({
  nome: z.string().min(2),
  toleranciaMinutos: z.number().int().min(0).max(10).default(10),
  dias: z
    .array(
      z.object({
        diaSemana: z.number().int().min(0).max(6),
        folga: z.boolean().default(false),
        entrada1: hhmm.nullish(),
        saida1: hhmm.nullish(),
        entrada2: hhmm.nullish(),
        saida2: hhmm.nullish(),
      }),
    )
    .length(7, 'Informe os 7 dias da semana'),
});

@Controller('horarios')
@Perfis('ADMIN', 'GESTOR')
export class HorariosController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  @Get()
  listar(@Usuario() u: UsuarioLogado) {
    return this.prisma.horario.findMany({
      where: { clienteId: u.clienteId },
      orderBy: { nome: 'asc' },
      include: { dias: { orderBy: { diaSemana: 'asc' } }, _count: { select: { colaboradores: true } } },
    });
  }

  @Post()
  async criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(HorarioSchema)) dados: z.infer<typeof HorarioSchema>) {
    const h = await this.prisma.horario.create({
      data: {
        clienteId: u.clienteId,
        nome: dados.nome,
        toleranciaMinutos: dados.toleranciaMinutos,
        dias: { create: dados.dias },
      },
      include: { dias: true },
    });
    await this.auditoria.registrar(u, 'criar', 'horario', h.id, { nome: h.nome });
    return h;
  }
}
