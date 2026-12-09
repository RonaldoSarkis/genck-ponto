import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { datasEntre } from '../apuracao/tempo';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';

const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use AAAA-MM-DD');
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm');

const JustificativaBase = z.object({
  nome: z.string().trim().min(2).max(60),
  abona: z.boolean(),
  // Folga compensatória: o tempo abonado sai do banco de horas (só faz sentido se abona).
  compensaBanco: z.boolean(),
});
const JustificativaSchema = JustificativaBase.extend({ abona: z.boolean().default(true), compensaBanco: z.boolean().default(false) });
// Sem valores padrão: no zod 4, .partial() manteria os defaults e uma alteração parcial sobrescreveria campos.
const JustificativaAlteracao = JustificativaBase.partial().extend({ ativo: z.boolean().optional() });

const AbonoSchema = z
  .object({
    colaboradorId: z.string().uuid(),
    justificativaId: z.string().uuid(),
    dataInicio: data,
    dataFim: data.optional(),
    inicio: hora.nullish(),
    fim: hora.nullish(),
    observacao: z.string().trim().max(300).nullish(),
  })
  .refine((a) => !a.dataFim || a.dataFim >= a.dataInicio, { message: 'Período inválido', path: ['dataFim'] })
  .refine((a) => !a.inicio === !a.fim, { message: 'Informe início e fim, ou deixe os dois vazios para o dia inteiro', path: ['fim'] })
  .refine((a) => !a.inicio || !a.fim || a.fim > a.inicio, { message: 'O fim precisa ser depois do início', path: ['fim'] })
  .refine((a) => !a.inicio || !a.dataFim || a.dataFim === a.dataInicio, { message: 'Abono por horário vale para um único dia', path: ['dataFim'] });

/** Limite de dias por lançamento (atestados longos devem virar afastamento, na Fase 2). */
const MAX_DIAS = 31;

export const JUSTIFICATIVAS_PADRAO = [
  { nome: 'Atestado médico', abona: true },
  { nome: 'Declaração de comparecimento', abona: true },
  { nome: 'Folga compensatória', abona: true, compensaBanco: true },
  { nome: 'Serviço externo', abona: true },
  { nome: 'Falta não remunerada', abona: false },
];

@Controller()
@Perfis('ADMIN', 'GESTOR')
export class JustificativasController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  @Get('justificativas')
  async listar(@Usuario() u: UsuarioLogado) {
    // Primeiro uso: cria a lista padrão para não começar vazio.
    if (!(await this.prisma.justificativa.count({ where: { clienteId: u.clienteId } }))) {
      await this.prisma.justificativa.createMany({ data: JUSTIFICATIVAS_PADRAO.map((j) => ({ ...j, clienteId: u.clienteId })), skipDuplicates: true });
    }
    return this.prisma.justificativa.findMany({ where: { clienteId: u.clienteId }, orderBy: [{ ativo: 'desc' }, { nome: 'asc' }] });
  }

  @Post('justificativas')
  async criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(JustificativaSchema)) dados: z.infer<typeof JustificativaSchema>) {
    if (dados.compensaBanco && !dados.abona) throw new BadRequestException('Só justificativas que abonam podem compensar no banco de horas');
    try {
      const j = await this.prisma.justificativa.create({ data: { ...dados, clienteId: u.clienteId } });
      await this.auditoria.registrar(u, 'criar', 'justificativa', j.id, dados);
      return j;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Já existe uma justificativa com este nome');
      throw e;
    }
  }

  @Patch('justificativas/:id')
  async alterar(
    @Usuario() u: UsuarioLogado,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(JustificativaAlteracao)) dados: z.infer<typeof JustificativaAlteracao>,
  ) {
    const atual = await this.prisma.justificativa.findFirst({ where: { id, clienteId: u.clienteId } });
    if (!atual) throw new NotFoundException('Justificativa não encontrada');
    if ((dados.compensaBanco ?? atual.compensaBanco) && !(dados.abona ?? atual.abona)) throw new BadRequestException('Só justificativas que abonam podem compensar no banco de horas');
    const j = await this.prisma.justificativa.update({ where: { id }, data: dados });
    await this.auditoria.registrar(u, 'atualizar', 'justificativa', id, dados);
    return j;
  }

  /** Lança a justificativa em um dia ou num período (um registro por dia). */
  @Post('abonos')
  async lancar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(AbonoSchema)) dados: z.infer<typeof AbonoSchema>) {
    const [colaborador, justificativa] = await Promise.all([
      this.prisma.colaborador.findFirst({ where: { id: dados.colaboradorId, empresa: { clienteId: u.clienteId } } }),
      this.prisma.justificativa.findFirst({ where: { id: dados.justificativaId, clienteId: u.clienteId } }),
    ]);
    if (!colaborador) throw new NotFoundException('Colaborador não encontrado');
    if (!justificativa) throw new NotFoundException('Justificativa não encontrada');
    if (!justificativa.ativo) throw new ForbiddenException('Justificativa inativa');
    const fim = dados.dataFim ?? dados.dataInicio;
    if ((Date.parse(`${fim}T00:00:00Z`) - Date.parse(`${dados.dataInicio}T00:00:00Z`)) / 86_400_000 >= MAX_DIAS) {
      throw new BadRequestException(`Lance no máximo ${MAX_DIAS} dias por vez`);
    }
    const dias = datasEntre(dados.dataInicio, fim);

    await this.prisma.abono.createMany({
      data: dias.map((d) => ({
        colaboradorId: colaborador.id,
        justificativaId: justificativa.id,
        data: new Date(`${d}T00:00:00Z`),
        inicio: dados.inicio ?? null,
        fim: dados.fim ?? null,
        observacao: dados.observacao ?? null,
        autorId: u.sub,
      })),
    });
    await this.auditoria.registrar(u, 'lancar', 'abono', colaborador.id, { justificativa: justificativa.nome, ...dados, dias: dias.length });
    return { dias: dias.length };
  }

  /** O abono não é apagado: fica cancelado, com quem e quando cancelou. */
  @Post('abonos/:id/cancelar')
  @HttpCode(204)
  async cancelar(@Usuario() u: UsuarioLogado, @Param('id', new ParseUUIDPipe()) id: string) {
    const a = await this.prisma.abono.findFirst({ where: { id, colaborador: { empresa: { clienteId: u.clienteId } } } });
    if (!a) throw new NotFoundException('Abono não encontrado');
    if (a.canceladoEm) throw new ConflictException('Este abono já foi cancelado');
    await this.prisma.abono.update({ where: { id }, data: { canceladoEm: new Date(), canceladoPorId: u.sub } });
    await this.auditoria.registrar(u, 'cancelar', 'abono', id);
  }
}
