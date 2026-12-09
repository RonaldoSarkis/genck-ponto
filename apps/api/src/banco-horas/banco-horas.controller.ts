import { Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { CartaoService } from '../cartao/cartao.service';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { garantirPeriodoAberto } from '../fechamento/periodo';
import { PrismaService } from '../prisma/prisma.service';

const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use AAAA-MM-DD');

const RegraBase = z.object({
  nome: z.string().trim().min(2).max(60),
  // CLT art. 59: acordo individual até 6 meses; acordo ou convenção coletiva até 12.
  validadeMeses: z.number().int().min(1).max(12),
  extrasParaBanco: z.boolean(),
  debitosDoBanco: z.boolean(),
  faltasDoBanco: z.boolean(),
  multiplicadorDescanso: z.number().min(1).max(3).multipleOf(0.25),
});
const RegraSchema = RegraBase.extend({
  extrasParaBanco: z.boolean().default(true),
  debitosDoBanco: z.boolean().default(true),
  faltasDoBanco: z.boolean().default(false),
  multiplicadorDescanso: z.number().min(1).max(3).multipleOf(0.25).default(1),
});
// Sem valores padrão: no zod 4, .partial() manteria os defaults e sobrescreveria campos não enviados.
const RegraAlteracao = RegraBase.partial().extend({ ativo: z.boolean().optional() });

const VinculoSchema = z.object({ regraBancoId: z.string().uuid().nullable(), bancoInicio: data.nullish() });

const LancamentoSchema = z
  .object({
    data,
    tipo: z.enum(['SALDO_INICIAL', 'AJUSTE', 'PAGAMENTO']),
    // Minutos com sinal: positivo credita, negativo debita. Pagamento é sempre débito.
    minutos: z.number().int().min(-100_000).max(100_000).refine((m) => m !== 0, 'Informe os minutos'),
    motivo: z.string().trim().min(5).max(300),
  })
  .refine((l) => l.tipo !== 'PAGAMENTO' || l.minutos < 0, { message: 'Pagamento deve ser informado como débito (minutos negativos)', path: ['minutos'] });

const ReferenciaSchema = z.object({ referencia: data.optional() });
const ListaSchema = z.object({ empresaId: z.string().uuid().optional(), pagina: z.coerce.number().int().min(1).max(1000).default(1), referencia: data.optional() });

/** Saldos calculados por página: o cálculo percorre até 18 meses de cada colaborador. */
const POR_PAGINA = 20;

@Controller('banco-horas')
@Perfis('ADMIN', 'GESTOR')
export class BancoHorasController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cartao: CartaoService,
    private readonly auditoria: AuditoriaService,
  ) {}

  @Get('regras')
  regras(@Usuario() u: UsuarioLogado) {
    return this.prisma.regraBancoHoras.findMany({
      where: { clienteId: u.clienteId },
      include: { _count: { select: { colaboradores: true } } },
      orderBy: [{ ativo: 'desc' }, { nome: 'asc' }],
    });
  }

  @Post('regras')
  @Perfis('ADMIN')
  async criarRegra(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(RegraSchema)) dados: z.infer<typeof RegraSchema>) {
    try {
      const r = await this.prisma.regraBancoHoras.create({ data: { ...dados, clienteId: u.clienteId } });
      await this.auditoria.registrar(u, 'criar', 'regra_banco_horas', r.id, dados);
      return r;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Já existe uma regra com este nome');
      throw e;
    }
  }

  @Patch('regras/:id')
  @Perfis('ADMIN')
  async alterarRegra(
    @Usuario() u: UsuarioLogado,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(RegraAlteracao)) dados: z.infer<typeof RegraAlteracao>,
  ) {
    if (!(await this.prisma.regraBancoHoras.findFirst({ where: { id, clienteId: u.clienteId } }))) throw new NotFoundException('Regra não encontrada');
    try {
      const r = await this.prisma.regraBancoHoras.update({ where: { id }, data: dados });
      await this.auditoria.registrar(u, 'atualizar', 'regra_banco_horas', id, dados);
      return r;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Já existe uma regra com este nome');
      throw e;
    }
  }

  /** Coloca ou tira o colaborador do banco de horas. */
  @Patch('colaboradores/:colaboradorId')
  @Perfis('ADMIN')
  async vincular(
    @Usuario() u: UsuarioLogado,
    @Param('colaboradorId', new ParseUUIDPipe()) colaboradorId: string,
    @Body(new ZodPipe(VinculoSchema)) dados: z.infer<typeof VinculoSchema>,
  ) {
    const c = await this.prisma.colaborador.findFirst({ where: { id: colaboradorId, empresa: { clienteId: u.clienteId } } });
    if (!c) throw new NotFoundException('Colaborador não encontrado');
    if (dados.regraBancoId) {
      const r = await this.prisma.regraBancoHoras.findFirst({ where: { id: dados.regraBancoId, clienteId: u.clienteId } });
      if (!r) throw new NotFoundException('Regra não encontrada');
      if (!r.ativo) throw new ForbiddenException('Regra inativa');
    }
    await this.prisma.colaborador.update({
      where: { id: colaboradorId },
      data: { regraBancoId: dados.regraBancoId, bancoInicio: dados.bancoInicio ? new Date(`${dados.bancoInicio}T00:00:00Z`) : null },
    });
    await this.auditoria.registrar(u, 'vincular_banco', 'colaborador', colaboradorId, dados);
    return { ok: true };
  }

  /** Saldos de uma página de colaboradores que estão no banco. */
  @Get('saldos')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async saldos(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(ListaSchema)) q: z.infer<typeof ListaSchema>) {
    const where: Prisma.ColaboradorWhereInput = { empresa: { clienteId: u.clienteId }, ativo: true, regraBancoId: { not: null }, ...(q.empresaId ? { empresaId: q.empresaId } : {}) };
    const [total, colaboradores] = await Promise.all([
      this.prisma.colaborador.count({ where }),
      this.prisma.colaborador.findMany({ where, orderBy: { nome: 'asc' }, skip: (q.pagina - 1) * POR_PAGINA, take: POR_PAGINA, select: { id: true, nome: true, matricula: true } }),
    ]);
    const itens = [];
    for (const c of colaboradores) {
      const s = await this.cartao.saldoBanco(u.clienteId, c.id, q.referencia);
      itens.push({ ...c, ...(s.possuiBanco ? { regra: s.regra.nome, saldoMin: s.saldoMin, vencidoMin: s.vencidoMin, vencendo30DiasMin: s.vencendo30DiasMin, diasPendentes: s.diasPendentes } : {}) });
    }
    return { total, pagina: q.pagina, porPagina: POR_PAGINA, itens };
  }

  @Get('meu/saldo')
  @Perfis('ADMIN', 'GESTOR', 'COLABORADOR')
  meuSaldo(@Usuario() u: UsuarioLogado) {
    if (!u.colaboradorId) throw new ForbiddenException('Seu usuário não está vinculado a um colaborador');
    return this.cartao.saldoBanco(u.clienteId, u.colaboradorId);
  }

  @Get(':colaboradorId/saldo')
  saldo(@Usuario() u: UsuarioLogado, @Param('colaboradorId', new ParseUUIDPipe()) colaboradorId: string, @Query(new ZodPipe(ReferenciaSchema)) q: z.infer<typeof ReferenciaSchema>) {
    return this.cartao.saldoBanco(u.clienteId, colaboradorId, q.referencia);
  }

  @Get(':colaboradorId/lancamentos')
  async lancamentos(@Usuario() u: UsuarioLogado, @Param('colaboradorId', new ParseUUIDPipe()) colaboradorId: string) {
    await this.colaborador(u, colaboradorId);
    return this.prisma.lancamentoBanco.findMany({
      where: { colaboradorId },
      orderBy: [{ data: 'desc' }, { criadoEm: 'desc' }],
      take: 200,
      include: { autor: { select: { nome: true } }, canceladoPor: { select: { nome: true } } },
    });
  }

  @Post(':colaboradorId/lancamentos')
  async lancar(
    @Usuario() u: UsuarioLogado,
    @Param('colaboradorId', new ParseUUIDPipe()) colaboradorId: string,
    @Body(new ZodPipe(LancamentoSchema)) dados: z.infer<typeof LancamentoSchema>,
  ) {
    const c = await this.colaborador(u, colaboradorId);
    if (!c.regraBancoId) throw new ConflictException('O colaborador não está no banco de horas');
    await garantirPeriodoAberto(this.prisma, colaboradorId, dados.data);
    const l = await this.prisma.lancamentoBanco.create({
      data: { colaboradorId, data: new Date(`${dados.data}T00:00:00Z`), tipo: dados.tipo, minutos: dados.minutos, motivo: dados.motivo, autorId: u.sub },
    });
    await this.auditoria.registrar(u, 'lancar', 'banco_horas', l.id, { colaboradorId, ...dados });
    return l;
  }

  /** O lançamento não é apagado: fica cancelado, com quem e quando cancelou. */
  @Post('lancamentos/:id/cancelar')
  @HttpCode(204)
  async cancelar(@Usuario() u: UsuarioLogado, @Param('id', new ParseUUIDPipe()) id: string) {
    const l = await this.prisma.lancamentoBanco.findFirst({ where: { id, colaborador: { empresa: { clienteId: u.clienteId } } } });
    if (!l) throw new NotFoundException('Lançamento não encontrado');
    if (l.canceladoEm) throw new ConflictException('Este lançamento já foi cancelado');
    await garantirPeriodoAberto(this.prisma, l.colaboradorId, l.data.toISOString().slice(0, 10));
    await this.prisma.lancamentoBanco.update({ where: { id }, data: { canceladoEm: new Date(), canceladoPorId: u.sub } });
    await this.auditoria.registrar(u, 'cancelar', 'banco_horas', id);
  }

  private async colaborador(u: UsuarioLogado, id: string) {
    const c = await this.prisma.colaborador.findFirst({ where: { id, empresa: { clienteId: u.clienteId } } });
    if (!c) throw new NotFoundException('Colaborador não encontrado');
    return c;
  }
}
