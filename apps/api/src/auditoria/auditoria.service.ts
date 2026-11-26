import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { UsuarioLogado } from '../common/auth';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AuditoriaService {
  constructor(private readonly prisma: PrismaService) {}

  registrar(
    usuario: UsuarioLogado,
    acao: string,
    entidade: string,
    entidadeId?: string,
    dados?: Prisma.InputJsonValue,
  ) {
    return this.prisma.auditoria.create({
      data: { clienteId: usuario.clienteId, usuarioId: usuario.sub, acao, entidade, entidadeId, dados },
    });
  }
}
