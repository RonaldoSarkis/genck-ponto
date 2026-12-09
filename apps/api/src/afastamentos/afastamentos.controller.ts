import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { diasEntre, periodosAquisitivos, validarFerias } from '../apuracao/ferias';
import { partesLocais } from '../apuracao/tempo';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';

const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use AAAA-MM-DD');
const iso = (d: Date) => d.toISOString().slice(0, 10);
const dia = (s: string) => new Date(`${s}T00:00:00Z`);
const br = (d: Date) => iso(d).split('-').reverse().join('/');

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
  async criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(AfastamentoSchema)) dados: z.infer<typeof AfastamentoSchema>) {
    const c = await this.prisma.colaborador.findFirst({
      where: { id: dados.colaboradorId, empresa: { clienteId: u.clienteId } },
      include: { horario: { include: { dias: true } } },
    });
    if (!c) throw new NotFoundException('Colaborador não encontrado');
    if (dados.inicio < iso(c.admissao)) throw new BadRequestException('O início é anterior à admissão');
    if (c.demissao && dados.fim > iso(c.demissao)) throw new BadRequestException('O fim é posterior à demissão');

    const sobreposto = await this.prisma.afastamento.findFirst({
      where: { colaboradorId: c.id, canceladoEm: null, inicio: { lte: dia(dados.fim) }, fim: { gte: dia(dados.inicio) } },
    });
    if (sobreposto) throw new ConflictException(`Já existe um afastamento de ${br(sobreposto.inicio)} a ${br(sobreposto.fim)} nesse período`);

    let aquisitivoInicio: string | undefined;
    if (dados.tipo === 'FERIAS') {
      const { periodos, gozos } = await this.feriasDe(c.id, iso(c.admissao), c.demissao ? iso(c.demissao) : null, dados.inicio);
      const periodo = dados.aquisitivoInicio
        ? periodos.find((p) => p.inicio === dados.aquisitivoInicio)
        : periodos.find((p) => !p.emAquisicao && p.saldo > 0) ?? periodos.find((p) => p.saldo > 0);
      if (!periodo) throw new BadRequestException('Não há período aquisitivo com saldo para essas férias');
      // Feriados nos 2 dias seguintes ao início impedem começar as férias nesse dia.
      const proximos = await this.prisma.feriado.findMany({
        where: { clienteId: u.clienteId, data: { gt: dia(dados.inicio), lte: new Date(Date.parse(`${dados.inicio}T00:00:00Z`) + 2 * 86_400_000) } },
        select: { data: true },
      });
      const repouso = new Set((c.horario?.dias ?? []).filter((d) => d.folga).map((d) => d.diaSemana));
      if (!c.horario) repouso.add(0);
      const erros = validarFerias(dados.inicio, dados.fim, {
        periodo,
        anteriores: gozos.filter((g) => g.aquisitivoInicio === periodo.inicio),
        feriados: new Set(proximos.map((f) => iso(f.data))),
        diasRepouso: repouso,
      });
      // Férias antes de completar o período aquisitivo só como antecipação combinada: o gestor confirma pela observação.
      if (periodo.emAquisicao && !dados.observacao) erros.push('Período aquisitivo ainda não completo: registre na observação o acordo de antecipação');
      if (erros.length) throw new BadRequestException(erros.join('. '));
      aquisitivoInicio = periodo.inicio;
    }

    try {
      const a = await this.prisma.afastamento.create({
        data: {
          colaboradorId: c.id,
          tipo: dados.tipo,
          inicio: dia(dados.inicio),
          fim: dia(dados.fim),
          aquisitivoInicio: aquisitivoInicio ? dia(aquisitivoInicio) : null,
          observacao: dados.observacao ?? null,
          autorId: u.sub,
        },
      });
      // A observação pode conter dado de saúde: fica fora da trilha de auditoria.
      await this.auditoria.registrar(u, 'criar', 'afastamento', a.id, { colaboradorId: c.id, tipo: dados.tipo, inicio: dados.inicio, fim: dados.fim, aquisitivoInicio });
      return a;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError) throw new BadRequestException('Dados inválidos para o afastamento');
      throw e;
    }
  }

  @Post(':id/cancelar')
  @HttpCode(204)
  async cancelar(@Usuario() u: UsuarioLogado, @Param('id', new ParseUUIDPipe()) id: string) {
    const a = await this.prisma.afastamento.findFirst({ where: { id, colaborador: { empresa: { clienteId: u.clienteId } } } });
    if (!a) throw new NotFoundException('Afastamento não encontrado');
    if (a.canceladoEm) throw new ConflictException('Este afastamento já foi cancelado');
    await this.prisma.afastamento.update({ where: { id }, data: { canceladoEm: new Date(), canceladoPorId: u.sub } });
    await this.auditoria.registrar(u, 'cancelar', 'afastamento', id);
  }

  private async calcularFerias(clienteId: string, colaboradorId: string) {
    const c = await this.prisma.colaborador.findFirst({ where: { id: colaboradorId, empresa: { clienteId } } });
    if (!c) throw new NotFoundException('Colaborador não encontrado');
    const hoje = partesLocais(new Date()).data;
    const { periodos } = await this.feriasDe(c.id, iso(c.admissao), c.demissao ? iso(c.demissao) : null, hoje);
    return { admissao: iso(c.admissao), periodos };
  }

  private async feriasDe(colaboradorId: string, admissao: string, demissao: string | null, referencia: string) {
    const registros = await this.prisma.afastamento.findMany({
      where: { colaboradorId, tipo: 'FERIAS', canceladoEm: null },
      select: { inicio: true, fim: true, aquisitivoInicio: true },
    });
    const gozos = registros.map((r) => ({ aquisitivoInicio: iso(r.aquisitivoInicio!), inicio: iso(r.inicio), fim: iso(r.fim) }));
    // A referência vai até o início das férias pedidas, para permitir programar férias futuras.
    const hoje = partesLocais(new Date()).data;
    return { gozos, periodos: periodosAquisitivos(admissao, referencia > hoje ? referencia : hoje, gozos, demissao) };
  }
}
