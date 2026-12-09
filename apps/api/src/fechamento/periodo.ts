import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

const br = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

/**
 * Impede alterar a apuração de um período fechado (ajuste, abono, afastamento, banco de horas).
 * O banco de dados tem a mesma regra num gatilho; aqui a mensagem sai clara para quem usa.
 */
export async function garantirPeriodoAberto(db: Prisma.TransactionClient, colaboradorId: string, de: string, ate: string = de) {
  const f = await db.fechamentoPeriodo.findFirst({
    where: {
      reabertoEm: null,
      inicio: { lte: new Date(`${ate}T00:00:00Z`) },
      fim: { gte: new Date(`${de}T00:00:00Z`) },
      empresa: { colaboradores: { some: { id: colaboradorId } } },
    },
    select: { inicio: true, fim: true },
  });
  if (f) throw new ConflictException(`O período de ${br(f.inicio)} a ${br(f.fim)} está fechado. Peça ao administrador para reabrir antes de alterar.`);
}
