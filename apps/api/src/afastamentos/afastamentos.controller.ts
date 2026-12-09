import { Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { diasEntre } from '../apuracao/ferias';
import { partesLocais } from '../apuracao/tempo';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { garantirPeriodoAberto } from '../fechamento/periodo';
import { PrismaService } from '../prisma/prisma.service';
import { AfastamentosService } from './afastamentos.service';

const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use AAAA-MM-DD');
const iso = (d: Date) => d.toISOString().slice(0, 10);
const dia = (s: string) => new Date(`${s}T00:00:00Z`);

export const TIPOS_AFASTAMENTO = [
  'FERIAS',
  'LICENCA_MEDICA',
  'ACIDENTE_TRABALHO',
  'LICENCA_MATERNIDADE',
  'LICENCA_PATERNIDADE',
  'LICENCA_CASAMENTO',
  'LICENCA_LUTO',
  'SERVICO_MILITAR',
  'LICENCA_NAO_REMUNERADA',
  'SUSPENSAO',
  'OUTRO',
] as const;

/** Até 5 anos por lançamento: o banco também confere. */
const MAX_DIAS = 1830;

const AfastamentoSchema = z
  .object({
    colaboradorId: z.string().uuid(),
    tipo: z.enum(TIPOS_AFASTAMENTO),
    inicio: data,
    fim: data,
    // Só férias: período aquisitivo. Vazio = o mais antigo com saldo.
    aquisitivoInicio: data.optional(),
    observacao: z.string().trim().max(300).nullish(),
  })
  .refine((a) => a.fim >= a.inicio, { message: 'O fim precisa ser igual ou depois do início', path: ['fim'] })
  .refine((a) => diasEntre(a.inicio, a.fim) <= MAX_DIAS, { message: 'Período longo demais (máximo de 5 anos)', path: ['fim'] });

const ListaSchema = z.object({ colaboradorId: z.string().uuid().optional(), inicio: data.optional(), fim: data.optional(), incluirCancelados: z.enum(['true', 'false']).optional() });

@Controller('afastamentos')
@Perfis('ADMIN', 'GESTOR')
export class AfastamentosController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly servico: AfastamentosService,
  ) {}

  @Get()
  listar(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(ListaSchema)) q: z.infer<typeof ListaSchema>) {
    return this.prisma.afastamento.findMany({
      where: {
        colaborador: { empresa: { clienteId: u.clienteId } },
        ...(q.colaboradorId ? { colaboradorId: q.colaboradorId } : {}),
        ...(q.incluirCancelados === 'true' ? {} : { canceladoEm: null }),
        ...(q.fim ? { inicio: { lte: dia(q.fim) } } : {}),
        ...(q.inicio ? { fim: { gte: dia(q.inicio) } } : {}),
      },
      orderBy: { inicio: 'desc' },
      take: 300,
      include: { colaborador: { select: { id: true, nome: true, matricula: true } }, autor: { select: { nome: true } }, canceladoPor: { select: { nome: true } } },
    });
  }

  /** Períodos aquisitivos e saldo de férias. */
  @Get('ferias/:colaboradorId')
  async ferias(@Usuario() u: UsuarioLogado, @Param('colaboradorId', new ParseUUIDPipe()) colaboradorId: string) {
    return this.calcularFerias(u.clienteId, colaboradorId);
  }

  @Get('meus')
  @Perfis('ADMIN', 'GESTOR', 'COLABORADOR')
  async meus(@Usuario() u: UsuarioLogado) {
    if (!u.colaboradorId) throw new ForbiddenException('Seu usuário não está vinculado a um colaborador');
    const [lista, ferias] = await Promise.all([
      this.prisma.afastamento.findMany({
        where: { colaboradorId: u.colaboradorId, canceladoEm: null },
        orderBy: { inicio: 'desc' },
        take: 50,
        // Observação pode ter informação de saúde: o colaborador vê só tipo e datas.
        select: { id: true, tipo: true, inicio: true, fim: true },
      }),
      this.calcularFerias(u.clienteId, u.colaboradorId),
    ]);
    return { afastamentos: lista, ferias };
  }

  @Post()
  criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(AfastamentoSchema)) dados: z.infer<typeof AfastamentoSchema>) {
    return this.servico.criar(u, dados);
  }

  @Post(':id/cancelar')
  @HttpCode(204)
  async cancelar(@Usuario() u: UsuarioLogado, @Param('id', new ParseUUIDPipe()) id: string) {
    const a = await this.prisma.afastamento.findFirst({ where: { id, colaborador: { empresa: { clienteId: u.clienteId } } } });
    if (!a) throw new NotFoundException('Afastamento não encontrado');
    if (a.canceladoEm) throw new ConflictException('Este afastamento já foi cancelado');
    await garantirPeriodoAberto(this.prisma, a.colaboradorId, iso(a.inicio), iso(a.fim));
    await this.prisma.afastamento.update({ where: { id }, data: { canceladoEm: new Date(), canceladoPorId: u.sub } });
    await this.auditoria.registrar(u, 'cancelar', 'afastamento', id);
  }

  private async calcularFerias(clienteId: string, colaboradorId: string) {
    const c = await this.prisma.colaborador.findFirst({ where: { id: colaboradorId, empresa: { clienteId } } });
    if (!c) throw new NotFoundException('Colaborador não encontrado');
    const hoje = partesLocais(new Date()).data;
    const { periodos } = await this.servico.feriasDe(c.id, iso(c.admissao), c.demissao ? iso(c.demissao) : null, hoje);
    return { admissao: iso(c.admissao), periodos };
  }
}
