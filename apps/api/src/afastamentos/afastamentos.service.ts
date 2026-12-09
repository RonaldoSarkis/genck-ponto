import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { periodosAquisitivos, validarFerias } from '../apuracao/ferias';
import { partesLocais } from '../apuracao/tempo';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { UsuarioLogado } from '../common/auth';
import { garantirPeriodoAberto } from '../fechamento/periodo';
import { PrismaService } from '../prisma/prisma.service';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const dia = (s: string) => new Date(`${s}T00:00:00Z`);
const br = (d: Date) => iso(d).split('-').reverse().join('/');

export interface NovoAfastamento {
  colaboradorId: string;
  tipo: 'FERIAS' | 'LICENCA_MEDICA' | 'ACIDENTE_TRABALHO' | 'LICENCA_MATERNIDADE' | 'LICENCA_PATERNIDADE' | 'LICENCA_CASAMENTO' | 'LICENCA_LUTO' | 'SERVICO_MILITAR' | 'LICENCA_NAO_REMUNERADA' | 'SUSPENSAO' | 'OUTRO';
  inicio: string;
  fim: string;
  aquisitivoInicio?: string;
  observacao?: string | null;
}

@Injectable()
export class AfastamentosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** Valida e grava. Com simular = true só valida (usado ao abrir uma solicitação de férias). */
  async criar(u: UsuarioLogado, dados: NovoAfastamento, simular = false, db: Prisma.TransactionClient = this.prisma) {
    const c = await db.colaborador.findFirst({
      where: { id: dados.colaboradorId, empresa: { clienteId: u.clienteId } },
      include: { horario: { include: { dias: true } } },
    });
    if (!c) throw new NotFoundException('Colaborador não encontrado');
    if (dados.inicio < iso(c.admissao)) throw new BadRequestException('O início é anterior à admissão');
    if (c.demissao && dados.fim > iso(c.demissao)) throw new BadRequestException('O fim é posterior à demissão');
    await garantirPeriodoAberto(db, c.id, dados.inicio, dados.fim);

    const sobreposto = await db.afastamento.findFirst({
      where: { colaboradorId: c.id, canceladoEm: null, inicio: { lte: dia(dados.fim) }, fim: { gte: dia(dados.inicio) } },
    });
    if (sobreposto) throw new ConflictException(`Já existe um afastamento de ${br(sobreposto.inicio)} a ${br(sobreposto.fim)} nesse período`);

    let aquisitivoInicio: string | undefined;
    if (dados.tipo === 'FERIAS') {
      const { periodos, gozos } = await this.feriasDe(c.id, iso(c.admissao), c.demissao ? iso(c.demissao) : null, dados.inicio, db);
      const periodo = dados.aquisitivoInicio
        ? periodos.find((p) => p.inicio === dados.aquisitivoInicio)
        : periodos.find((p) => !p.emAquisicao && p.saldo > 0) ?? periodos.find((p) => p.saldo > 0);
      if (!periodo) throw new BadRequestException('Não há período aquisitivo com saldo para essas férias');
      // Feriados nos 2 dias seguintes ao início impedem começar as férias nesse dia.
      const proximos = await db.feriado.findMany({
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

    if (simular) return null;
    try {
      const a = await db.afastamento.create({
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
      await this.auditoria.registrar(u, 'criar', 'afastamento', a.id, { colaboradorId: c.id, tipo: dados.tipo, inicio: dados.inicio, fim: dados.fim, aquisitivoInicio }, db);
      return a;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError) throw new BadRequestException('Dados inválidos para o afastamento');
      throw e;
    }
  }

  async feriasDe(colaboradorId: string, admissao: string, demissao: string | null, referencia: string, db: Prisma.TransactionClient = this.prisma) {
    const registros = await db.afastamento.findMany({
      where: { colaboradorId, tipo: 'FERIAS', canceladoEm: null },
      select: { inicio: true, fim: true, aquisitivoInicio: true },
    });
    const gozos = registros.map((r) => ({ aquisitivoInicio: iso(r.aquisitivoInicio!), inicio: iso(r.inicio), fim: iso(r.fim) }));
    // A referência vai até o início das férias pedidas, para permitir programar férias futuras.
    const hoje = partesLocais(new Date()).data;
    return { gozos, periodos: periodosAquisitivos(admissao, referencia > hoje ? referencia : hoje, gozos, demissao) };
  }
}
