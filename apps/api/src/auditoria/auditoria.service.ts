import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { UsuarioLogado } from '../common/auth';
import { PrismaService } from '../prisma/prisma.service';
import { sanitizar } from '../seguranca/sanitizar';

@Injectable()
export class AuditoriaService {
  constructor(private readonly prisma: PrismaService) {}

  /** Registra a ação. Dados sensíveis (CPF, PIS, senhas, tokens) são removidos antes de gravar. */
  registrar(usuario: UsuarioLogado, acao: string, entidade: string, entidadeId?: string, dados?: unknown, db: Prisma.TransactionClient = this.prisma) {
    return db.auditoria.create({
      data: {
        clienteId: usuario.clienteId,
        usuarioId: usuario.sub,
        acao,
        entidade,
        entidadeId,
        dados: dados === undefined ? undefined : (sanitizar(dados) as Prisma.InputJsonValue),
      },
    });
  }
}
