import { Body, Controller, Get, Post } from '@nestjs/common';
import { z } from 'zod';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';

const EmpresaSchema = z.object({
  razaoSocial: z.string().min(2),
  nomeFantasia: z.string().optional(),
  cnpj: z.string().transform((v) => v.replace(/\D/g, '')).pipe(z.string().length(14, 'CNPJ deve ter 14 dígitos')),
  cei: z.string().optional(),
  endereco: z.string().optional(),
});

@Controller('empresas')
@Perfis('ADMIN', 'GESTOR')
export class EmpresasController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  @Get()
  listar(@Usuario() u: UsuarioLogado) {
    return this.prisma.empresa.findMany({
      where: { clienteId: u.clienteId },
      orderBy: { razaoSocial: 'asc' },
      include: { departamentos: true, _count: { select: { colaboradores: true } } },
    });
  }

  @Post()
  @Perfis('ADMIN')
  async criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(EmpresaSchema)) dados: z.infer<typeof EmpresaSchema>) {
    const empresa = await this.prisma.empresa.create({ data: { ...dados, clienteId: u.clienteId } });
    await this.auditoria.registrar(u, 'criar', 'empresa', empresa.id, dados);
    return empresa;
  }
}
