import { Body, Controller, Get, NotFoundException, Param, Patch, Post, Query, ParseUUIDPipe } from '@nestjs/common';
import { z } from 'zod';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { cpfValido } from './documentos';

const soDigitos = (v: string) => v.replace(/\D/g, '');

const ColaboradorSchema = z.object({
  empresaId: z.string().uuid(),
  departamentoId: z.string().uuid().nullish(),
  funcaoId: z.string().uuid().nullish(),
  horarioId: z.string().uuid().nullish(),
  nome: z.string().min(2),
  cpf: z.string().transform(soDigitos).refine(cpfValido, 'CPF inválido'),
  pis: z.string().transform(soDigitos).optional(),
  matricula: z.string().optional(),
  email: z.string().email().optional().or(z.literal('').transform(() => undefined)),
  admissao: z.coerce.date(),
});

const FiltroSchema = z.object({
  busca: z.string().trim().max(100).optional(),
  empresaId: z.string().uuid().optional().or(z.literal('').transform(() => undefined)),
});

@Controller('colaboradores')
@Perfis('ADMIN', 'GESTOR')
export class ColaboradoresController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  @Get()
  listar(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(FiltroSchema)) filtro: z.infer<typeof FiltroSchema>) {
    const { busca, empresaId } = filtro;
    return this.prisma.colaborador.findMany({
      where: {
        empresa: { clienteId: u.clienteId },
        empresaId: empresaId || undefined,
        ...(busca
          ? { OR: [{ nome: { contains: busca, mode: 'insensitive' } }, { matricula: { contains: busca } }, { cpf: { contains: soDigitos(busca) || busca } }] }
          : {}),
      },
      orderBy: { nome: 'asc' },
      include: { empresa: { select: { razaoSocial: true } }, horario: { select: { nome: true } }, departamento: { select: { nome: true } }, regraBanco: { select: { id: true, nome: true } } },
    });
  }

  @Get(':id')
  async obter(@Usuario() u: UsuarioLogado, @Param('id', new ParseUUIDPipe()) id: string) {
    const c = await this.prisma.colaborador.findFirst({ where: { id, empresa: { clienteId: u.clienteId } } });
    if (!c) throw new NotFoundException('Colaborador não encontrado');
    return c;
  }

  @Post()
  async criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(ColaboradorSchema)) dados: z.infer<typeof ColaboradorSchema>) {
    await this.garantirEmpresa(u, dados.empresaId);
    const c = await this.prisma.colaborador.create({ data: dados });
    await this.auditoria.registrar(u, 'criar', 'colaborador', c.id, { nome: c.nome });
    return c;
  }

  @Patch(':id')
  async atualizar(
    @Usuario() u: UsuarioLogado,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(ColaboradorSchema.partial().extend({ demissao: z.coerce.date().nullish(), ativo: z.boolean().optional() })))
    dados: Partial<z.infer<typeof ColaboradorSchema>> & { demissao?: Date | null; ativo?: boolean },
  ) {
    await this.obter(u, id);
    if (dados.empresaId) await this.garantirEmpresa(u, dados.empresaId);
    const c = await this.prisma.colaborador.update({ where: { id }, data: dados });
    await this.auditoria.registrar(u, 'atualizar', 'colaborador', id, dados);
    return c;
  }

  private async garantirEmpresa(u: UsuarioLogado, empresaId: string) {
    const e = await this.prisma.empresa.findFirst({ where: { id: empresaId, clienteId: u.clienteId } });
    if (!e) throw new NotFoundException('Empresa não encontrada');
  }
}
