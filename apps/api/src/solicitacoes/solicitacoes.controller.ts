import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AfastamentosService } from '../afastamentos/afastamentos.service';
import { diasEntre } from '../apuracao/ferias';
import { partesLocais } from '../apuracao/tempo';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { AbonosService } from '../justificativas/abonos.service';
import { MarcacoesService } from '../marcacoes/marcacoes.service';
import { NotificacoesService } from '../notificacoes/notificacoes';
import { PrismaService } from '../prisma/prisma.service';

const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use AAAA-MM-DD');
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm');
const motivo = z.string().trim().min(5, 'Explique o motivo (mínimo de 5 caracteres)').max(300);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const dia = (s: string) => new Date(`${s}T00:00:00Z`);

const SolicitacaoSchema = z.discriminatedUnion('tipo', [
  z.object({ tipo: z.literal('INCLUSAO_MARCACAO'), data, hora, motivo }),
  z
    .object({
      tipo: z.literal('ABONO'),
      justificativaId: z.string().uuid(),
      dataInicio: data,
      dataFim: data.optional(),
      horaInicio: hora.optional(),
      horaFim: hora.optional(),
      motivo,
    })
    .refine((a) => !a.dataFim || a.dataFim >= a.dataInicio, { message: 'Período inválido', path: ['dataFim'] })
    .refine((a) => !a.horaInicio === !a.horaFim, { message: 'Informe início e fim, ou nenhum dos dois para o dia inteiro', path: ['horaFim'] })
    .refine((a) => !a.horaInicio || !a.horaFim || a.horaFim > a.horaInicio, { message: 'O fim precisa ser depois do início', path: ['horaFim'] }),
  z.object({ tipo: z.literal('FERIAS'), dataInicio: data, dataFim: data, motivo }).refine((a) => a.dataFim >= a.dataInicio, { message: 'Período inválido', path: ['dataFim'] }),
]);
type NovaSolicitacao = z.infer<typeof SolicitacaoSchema>;

const RespostaSchema = z.object({ resposta: z.string().trim().max(300).optional() });
const RecusaSchema = z.object({ resposta: z.string().trim().min(5, 'Explique o motivo da recusa').max(300) });
const ListaSchema = z.object({ status: z.enum(['PENDENTE', 'APROVADA', 'RECUSADA', 'CANCELADA']).optional() });

/** Pedidos em aberto por colaborador: evita fila infinita por engano ou abuso. */
const MAX_PENDENTES = 30;

const ROTULO = { INCLUSAO_MARCACAO: 'inclusão de marcação', ABONO: 'justificativa', FERIAS: 'férias' } as const;

@Controller('solicitacoes')
export class SolicitacoesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly marcacoes: MarcacoesService,
    private readonly abonos: AbonosService,
    private readonly afastamentos: AfastamentosService,
    private readonly notificacoes: NotificacoesService,
  ) {}

  /** Justificativas que o colaborador pode escolher ao pedir um abono. */
  @Get('opcoes')
  @Perfis('ADMIN', 'GESTOR', 'COLABORADOR')
  opcoes(@Usuario() u: UsuarioLogado) {
    return this.prisma.justificativa.findMany({ where: { clienteId: u.clienteId, ativo: true }, select: { id: true, nome: true }, orderBy: { nome: 'asc' } });
  }

  @Get('minhas')
  @Perfis('ADMIN', 'GESTOR', 'COLABORADOR')
  minhas(@Usuario() u: UsuarioLogado) {
    if (!u.colaboradorId) throw new ForbiddenException('Seu usuário não está vinculado a um colaborador');
    return this.prisma.solicitacao.findMany({
      where: { colaboradorId: u.colaboradorId },
      orderBy: { criadoEm: 'desc' },
      take: 100,
      include: { justificativa: { select: { nome: true } }, respondidoPor: { select: { nome: true } } },
    });
  }

  @Post()
  @Perfis('ADMIN', 'GESTOR', 'COLABORADOR')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(SolicitacaoSchema)) dados: NovaSolicitacao) {
    if (!u.colaboradorId) throw new ForbiddenException('Seu usuário não está vinculado a um colaborador');
    const colaborador = await this.prisma.colaborador.findFirst({ where: { id: u.colaboradorId, empresa: { clienteId: u.clienteId } } });
    if (!colaborador) throw new ForbiddenException('Colaborador não encontrado');
    if ((await this.prisma.solicitacao.count({ where: { colaboradorId: colaborador.id, status: 'PENDENTE' } })) >= MAX_PENDENTES) {
      throw new ConflictException(`Você já tem ${MAX_PENDENTES} pedidos aguardando resposta`);
    }
    const hoje = partesLocais(new Date()).data;

    // Valida já na abertura, com as mesmas regras da aprovação, para o colaborador saber na hora.
    let registro: Prisma.SolicitacaoUncheckedCreateInput;
    const base = { colaboradorId: colaborador.id, solicitanteId: u.sub, tipo: dados.tipo, motivo: dados.motivo };
    if (dados.tipo === 'INCLUSAO_MARCACAO') {
      if (dados.data > hoje) throw new BadRequestException('Não é possível pedir marcação no futuro');
      if (dados.data < iso(colaborador.admissao)) throw new BadRequestException('Data anterior à admissão');
      if (diasEntre(dados.data, hoje) > 90) throw new BadRequestException('Pedidos de marcação valem para os últimos 90 dias');
      const dataHora = new Date(`${dados.data}T${dados.hora}:00-03:00`);
      if (dataHora > new Date()) throw new BadRequestException('Não é possível pedir marcação no futuro');
      registro = { ...base, dataHora };
    } else if (dados.tipo === 'ABONO') {
      if (diasEntre(dados.dataInicio, hoje) > 90) throw new BadRequestException('Justificativas valem para os últimos 90 dias');
      if (dados.horaInicio && dados.dataFim && dados.dataFim !== dados.dataInicio) throw new BadRequestException('Justificativa por horário vale para um único dia');
      await this.abonos.lancar(u, this.abonoDe({ ...dados, colaboradorId: colaborador.id }), true);
      registro = {
        ...base,
        justificativaId: dados.justificativaId,
        dataInicio: dia(dados.dataInicio),
        dataFim: dia(dados.dataFim ?? dados.dataInicio),
        horaInicio: dados.horaInicio ?? null,
        horaFim: dados.horaFim ?? null,
      };
    } else {
      if (dados.dataInicio <= hoje) throw new BadRequestException('Férias precisam ser pedidas com antecedência');
      await this.afastamentos.criar(u, { colaboradorId: colaborador.id, tipo: 'FERIAS', inicio: dados.dataInicio, fim: dados.dataFim, observacao: dados.motivo }, true);
      registro = { ...base, dataInicio: dia(dados.dataInicio), dataFim: dia(dados.dataFim) };
    }

    const s = await this.prisma.solicitacao.create({ data: registro });
    await this.auditoria.registrar(u, 'solicitar', 'solicitacao', s.id, { tipo: dados.tipo });
    await this.notificacoes.avisar(await this.notificacoes.gestoresDo(u.clienteId, u.sub), {
      titulo: 'Nova solicitação',
      texto: `${colaborador.nome} pediu ${ROTULO[dados.tipo]}.`,
      link: '/solicitacoes',
    });
    return s;
  }

  @Post(':id/cancelar')
  @Perfis('ADMIN', 'GESTOR', 'COLABORADOR')
  @HttpCode(204)
  async cancelar(@Usuario() u: UsuarioLogado, @Param('id', new ParseUUIDPipe()) id: string) {
    const s = await this.prisma.solicitacao.findFirst({ where: { id, solicitanteId: u.sub } });
    if (!s) throw new NotFoundException('Solicitação não encontrada');
    if (s.status !== 'PENDENTE') throw new ConflictException('Só pedidos aguardando resposta podem ser cancelados');
    await this.prisma.solicitacao.update({ where: { id }, data: { status: 'CANCELADA', respondidoEm: new Date(), respondidoPorId: u.sub } });
    await this.auditoria.registrar(u, 'cancelar', 'solicitacao', id);
  }

  @Get()
  @Perfis('ADMIN', 'GESTOR')
  listar(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(ListaSchema)) q: z.infer<typeof ListaSchema>) {
    return this.prisma.solicitacao.findMany({
      where: { colaborador: { empresa: { clienteId: u.clienteId } }, ...(q.status ? { status: q.status } : {}) },
      orderBy: { criadoEm: q.status === 'PENDENTE' ? 'asc' : 'desc' },
      take: 200,
      include: {
        colaborador: { select: { id: true, nome: true, matricula: true } },
        justificativa: { select: { nome: true } },
        respondidoPor: { select: { nome: true } },
      },
    });
  }

  /** Aprova e já executa: inclui a marcação, lança o abono ou programa as férias. Tudo ou nada. */
  @Post(':id/aprovar')
  @Perfis('ADMIN', 'GESTOR')
  async aprovar(@Usuario() u: UsuarioLogado, @Param('id', new ParseUUIDPipe()) id: string, @Body(new ZodPipe(RespostaSchema)) r: z.infer<typeof RespostaSchema>) {
    const s = await this.pendente(u, id);
    const resultado = await this.prisma.$transaction(async (tx) => {
      // Trava a linha: duas aprovações ao mesmo tempo não executam a ação duas vezes.
      const travada = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM solicitacoes WHERE id = ${id} AND status = 'PENDENTE' FOR UPDATE`;
      if (!travada.length) throw new ConflictException('Esta solicitação já foi respondida');
      let resultadoId: string | undefined;
      const motivoAjuste = `Solicitado pelo colaborador: ${s.motivo}`;
      if (s.tipo === 'INCLUSAO_MARCACAO') {
        resultadoId = (await this.marcacoes.ajustar(u, { colaboradorId: s.colaboradorId, tipo: 'INCLUSAO', dataHora: s.dataHora!, motivo: motivoAjuste }, tx)).id;
      } else if (s.tipo === 'ABONO') {
        await this.abonos.lancar(
          u,
          this.abonoDe({
            colaboradorId: s.colaboradorId,
            justificativaId: s.justificativaId!,
            dataInicio: iso(s.dataInicio!),
            dataFim: iso(s.dataFim!),
            horaInicio: s.horaInicio ?? undefined,
            horaFim: s.horaFim ?? undefined,
            motivo: s.motivo,
          }),
          false,
          tx,
        );
      } else {
        const a = await this.afastamentos.criar(u, { colaboradorId: s.colaboradorId, tipo: 'FERIAS', inicio: iso(s.dataInicio!), fim: iso(s.dataFim!), observacao: s.motivo }, false, tx);
        resultadoId = a?.id;
      }
      await tx.solicitacao.update({ where: { id }, data: { status: 'APROVADA', respondidoEm: new Date(), respondidoPorId: u.sub, resposta: r.resposta || null, resultadoId } });
      await this.auditoria.registrar(u, 'aprovar', 'solicitacao', id, { tipo: s.tipo }, tx);
      await this.notificacoes.avisar([s.solicitanteId], { titulo: 'Solicitação aprovada', texto: `Seu pedido de ${ROTULO[s.tipo]} foi aprovado.`, link: '/minhas-solicitacoes' }, tx);
      return { id, status: 'APROVADA' as const };
    });
    return resultado;
  }

  @Post(':id/recusar')
  @Perfis('ADMIN', 'GESTOR')
  async recusar(@Usuario() u: UsuarioLogado, @Param('id', new ParseUUIDPipe()) id: string, @Body(new ZodPipe(RecusaSchema)) r: z.infer<typeof RecusaSchema>) {
    const s = await this.pendente(u, id);
    const n = await this.prisma.solicitacao.updateMany({
      where: { id, status: 'PENDENTE' },
      data: { status: 'RECUSADA', respondidoEm: new Date(), respondidoPorId: u.sub, resposta: r.resposta },
    });
    if (!n.count) throw new ConflictException('Esta solicitação já foi respondida');
    await this.auditoria.registrar(u, 'recusar', 'solicitacao', id, { tipo: s.tipo });
    await this.notificacoes.avisar([s.solicitanteId], { titulo: 'Solicitação recusada', texto: `Seu pedido de ${ROTULO[s.tipo]} foi recusado.`, link: '/minhas-solicitacoes' });
    return { id, status: 'RECUSADA' as const };
  }

  private async pendente(u: UsuarioLogado, id: string) {
    const s = await this.prisma.solicitacao.findFirst({ where: { id, colaborador: { empresa: { clienteId: u.clienteId } } } });
    if (!s) throw new NotFoundException('Solicitação não encontrada');
    // Segregação de funções: ninguém aprova o próprio pedido.
    if (s.solicitanteId === u.sub || s.colaboradorId === u.colaboradorId) throw new ForbiddenException('Você não pode responder o seu próprio pedido');
    if (s.status !== 'PENDENTE') throw new ConflictException('Esta solicitação já foi respondida');
    return s;
  }

  private abonoDe(d: { colaboradorId: string; justificativaId: string; dataInicio: string; dataFim?: string; horaInicio?: string; horaFim?: string; motivo: string }) {
    return {
      colaboradorId: d.colaboradorId,
      justificativaId: d.justificativaId,
      dataInicio: d.dataInicio,
      dataFim: d.dataFim,
      inicio: d.horaInicio ?? null,
      fim: d.horaFim ?? null,
      observacao: `Solicitado pelo colaborador: ${d.motivo}`,
    };
  }
}
