import { Body, ConflictException, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';

const vazioParaNulo = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const texto = (max: number) => z.preprocess(vazioParaNulo, z.string().trim().max(max).nullish());

const EquipamentoSchema = z.object({
  empresaId: z.string().uuid(),
  nome: z.string().trim().min(2).max(80),
  tipo: z.enum(['REP_C', 'REP_A', 'REP_P']),
  fabricante: texto(40),
  modelo: texto(60),
  // Número de fabricação do REP (17 dígitos no REP-C da Portaria 671). Aceita outros formatos para REP-A/REP-P.
  numeroSerie: z.preprocess(vazioParaNulo, z.string().trim().regex(/^[A-Za-z0-9.\-/]{3,30}$/, 'Número de série inválido').nullish()),
  ip: z.preprocess(vazioParaNulo, z.union([z.ipv4(), z.ipv6()]).nullish()),
});

@Controller('equipamentos')
@Perfis('ADMIN', 'GESTOR')
export class EquipamentosController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  @Get()
  listar(@Usuario() u: UsuarioLogado) {
    return this.prisma.equipamento.findMany({
      where: { empresa: { clienteId: u.clienteId } },
      orderBy: [{ ativo: 'desc' }, { nome: 'asc' }],
      include: {
        empresa: { select: { razaoSocial: true } },
        _count: { select: { marcacoes: true } },
        importacoes: { orderBy: { criadoEm: 'desc' }, take: 1, select: { criadoEm: true, importadas: true } },
      },
    });
  }

  @Post()
  @Perfis('ADMIN')
  async criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(EquipamentoSchema)) dados: z.infer<typeof EquipamentoSchema>) {
    await this.garantirEmpresa(u, dados.empresaId);
    return this.salvar(() => this.prisma.equipamento.create({ data: dados }), u, 'criar');
  }

  @Patch(':id')
  @Perfis('ADMIN')
  async alterar(
    @Usuario() u: UsuarioLogado,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodPipe(EquipamentoSchema.omit({ empresaId: true }).partial().extend({ ativo: z.boolean().optional() })))
    dados: Partial<Omit<z.infer<typeof EquipamentoSchema>, 'empresaId'>> & { ativo?: boolean },
  ) {
    const atual = await this.prisma.equipamento.findFirst({ where: { id, empresa: { clienteId: u.clienteId } } });
    if (!atual) throw new NotFoundException('Equipamento não encontrado');
    return this.salvar(() => this.prisma.equipamento.update({ where: { id }, data: dados }), u, 'atualizar');
  }

  private async salvar<T extends { id: string }>(op: () => Promise<T>, u: UsuarioLogado, acao: string) {
    try {
      const e = await op();
      await this.auditoria.registrar(u, acao, 'equipamento', e.id, e);
      return e;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Já existe um equipamento com este número de série nesta empresa');
      throw e;
    }
  }

  private async garantirEmpresa(u: UsuarioLogado, empresaId: string) {
    if (!(await this.prisma.empresa.findFirst({ where: { id: empresaId, clienteId: u.clienteId } }))) throw new NotFoundException('Empresa não encontrada');
  }
}
