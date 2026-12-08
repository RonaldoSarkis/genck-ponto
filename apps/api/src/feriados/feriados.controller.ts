import { Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { feriadosNacionais } from '../apuracao/feriados-nacionais';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';

const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use AAAA-MM-DD');
const FeriadoSchema = z.object({ data, descricao: z.string().trim().min(2).max(100) });
const AnoSchema = z.object({ ano: z.coerce.number().int().min(2000).max(2100) });

@Controller('feriados')
@Perfis('ADMIN', 'GESTOR')
export class FeriadosController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  @Get()
  async listar(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(AnoSchema)) { ano }: z.infer<typeof AnoSchema>) {
    const lista = await this.prisma.feriado.findMany({
      where: { clienteId: u.clienteId, data: { gte: new Date(`${ano}-01-01T00:00:00Z`), lte: new Date(`${ano}-12-31T00:00:00Z`) } },
      orderBy: { data: 'asc' },
    });
    return lista.map((f) => ({ id: f.id, data: f.data.toISOString().slice(0, 10), descricao: f.descricao }));
  }

  @Post()
  async criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(FeriadoSchema)) dados: z.infer<typeof FeriadoSchema>) {
    try {
      const f = await this.prisma.feriado.create({ data: { clienteId: u.clienteId, data: new Date(`${dados.data}T00:00:00Z`), descricao: dados.descricao } });
      await this.auditoria.registrar(u, 'criar', 'feriado', f.id, dados);
      return { id: f.id, data: f.data.toISOString().slice(0, 10), descricao: f.descricao };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Já existe um feriado nesta data');
      throw e;
    }
  }

  /** Inclui os feriados nacionais do ano que ainda não estão cadastrados. */
  @Post('nacionais')
  @HttpCode(200)
  async nacionais(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(AnoSchema)) { ano }: z.infer<typeof AnoSchema>) {
    const r = await this.prisma.feriado.createMany({
      data: feriadosNacionais(ano).map((f) => ({ clienteId: u.clienteId, data: new Date(`${f.data}T00:00:00Z`), descricao: f.descricao })),
      skipDuplicates: true,
    });
    await this.auditoria.registrar(u, 'importar_nacionais', 'feriado', undefined, { ano, incluidos: r.count });
    return { incluidos: r.count };
  }

  @Delete(':id')
  @HttpCode(204)
  async excluir(@Usuario() u: UsuarioLogado, @Param('id', new ParseUUIDPipe()) id: string) {
    const f = await this.prisma.feriado.findFirst({ where: { id, clienteId: u.clienteId } });
    if (!f) throw new NotFoundException('Feriado não encontrado');
    await this.prisma.feriado.delete({ where: { id } });
    await this.auditoria.registrar(u, 'excluir', 'feriado', id, { data: f.data.toISOString().slice(0, 10), descricao: f.descricao });
  }
}
