import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { datasEntre } from '../apuracao/tempo';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { UsuarioLogado } from '../common/auth';
import { garantirPeriodoAberto } from '../fechamento/periodo';
import { PrismaService } from '../prisma/prisma.service';

/** Limite de dias por lançamento (períodos longos devem virar afastamento). */
const MAX_DIAS = 31;

export interface NovoAbono {
  colaboradorId: string;
  justificativaId: string;
  dataInicio: string;
  dataFim?: string;
  inicio?: string | null;
  fim?: string | null;
  observacao?: string | null;
}

@Injectable()
export class AbonosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** Valida e grava. Com simular = true só valida (usado ao abrir uma solicitação). */
  async lancar(u: UsuarioLogado, dados: NovoAbono, simular = false, db: Prisma.TransactionClient = this.prisma) {
    const [colaborador, justificativa] = await Promise.all([
      db.colaborador.findFirst({ where: { id: dados.colaboradorId, empresa: { clienteId: u.clienteId } } }),
      db.justificativa.findFirst({ where: { id: dados.justificativaId, clienteId: u.clienteId } }),
    ]);
    if (!colaborador) throw new NotFoundException('Colaborador não encontrado');
    if (!justificativa) throw new NotFoundException('Justificativa não encontrada');
    if (!justificativa.ativo) throw new ForbiddenException('Justificativa inativa');
    const fim = dados.dataFim ?? dados.dataInicio;
    if ((Date.parse(`${fim}T00:00:00Z`) - Date.parse(`${dados.dataInicio}T00:00:00Z`)) / 86_400_000 >= MAX_DIAS) {
      throw new BadRequestException(`Lance no máximo ${MAX_DIAS} dias por vez`);
    }
    const dias = datasEntre(dados.dataInicio, fim);
    await garantirPeriodoAberto(db, colaborador.id, dados.dataInicio, fim);
    if (simular) return { dias: dias.length };

    await db.abono.createMany({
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
    await this.auditoria.registrar(u, 'lancar', 'abono', colaborador.id, { justificativa: justificativa.nome, ...dados, dias: dias.length }, db);
    return { dias: dias.length };
  }
}
