import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { OrigemMarcacao, Prisma, TipoAjuste } from '@prisma/client';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { UsuarioLogado } from '../common/auth';
import { PrismaService } from '../prisma/prisma.service';
import { partesLocais } from '../apuracao/tempo';
import { garantirPeriodoAberto } from '../fechamento/periodo';
import { hashMarcacao } from './integridade';

@Injectable()
export class MarcacoesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /**
   * Registra uma marcação original com NSR sequencial por empresa.
   * A linha da empresa é travada durante a transação para que dois registros simultâneos
   * nunca recebam o mesmo NSR.
   */
  async registrar(params: {
    colaboradorId: string;
    clienteId: string;
    origem: OrigemMarcacao;
    latitude?: number;
    longitude?: number;
    equipamentoId?: string;
    dataHora?: Date;
  }) {
    const colaborador = await this.prisma.colaborador.findFirst({
      where: { id: params.colaboradorId, empresa: { clienteId: params.clienteId } },
      include: { empresa: true },
    });
    if (!colaborador) throw new NotFoundException('Colaborador não encontrado');
    if (!colaborador.ativo) throw new ForbiddenException('Colaborador inativo não pode registrar ponto');

    // Evita marcação duplicada por clique repetido (intervalo mínimo de 1 minuto).
    const recente = await this.prisma.marcacao.findFirst({
      where: { colaboradorId: colaborador.id, dataHora: { gte: new Date(Date.now() - 60_000) } },
    });
    if (recente && !params.dataHora) {
      throw new BadRequestException('Você já registrou o ponto há menos de 1 minuto');
    }

    const marcacao = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM empresas WHERE id = ${colaborador.empresaId} FOR UPDATE`;
      const ultima = await tx.marcacao.findFirst({
        where: { empresaId: colaborador.empresaId },
        orderBy: { nsr: 'desc' },
        select: { nsr: true, hash: true },
      });
      const nsr = (ultima?.nsr ?? 0) + 1;
      const dataHora = params.dataHora ?? new Date();
      dataHora.setMilliseconds(0);
      const hashAnterior = ultima?.hash ?? null;
      return tx.marcacao.create({
        data: {
          empresaId: colaborador.empresaId,
          colaboradorId: colaborador.id,
          equipamentoId: params.equipamentoId,
          nsr,
          dataHora,
          origem: params.origem,
          latitude: params.latitude,
          longitude: params.longitude,
          hashAnterior,
          hash: hashMarcacao({ hashAnterior, empresaId: colaborador.empresaId, nsr, cpf: colaborador.cpf, dataHora }),
        },
      });
    });

    return {
      marcacao,
      comprovante: {
        titulo: 'Comprovante de Registro de Ponto do Trabalhador',
        empregador: colaborador.empresa.razaoSocial,
        cnpj: colaborador.empresa.cnpj,
        local: colaborador.empresa.endereco,
        trabalhador: colaborador.nome,
        cpf: colaborador.cpf,
        dataHora: marcacao.dataHora,
        nsr: marcacao.nsr,
        origem: marcacao.origem,
        codigoVerificacao: marcacao.hash,
      },
    };
  }

  async ajustar(
    u: UsuarioLogado,
    dados: { colaboradorId: string; tipo: TipoAjuste; marcacaoId?: string; dataHora?: Date; motivo: string },
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const colaborador = await db.colaborador.findFirst({
      where: { id: dados.colaboradorId, empresa: { clienteId: u.clienteId } },
    });
    if (!colaborador) throw new NotFoundException('Colaborador não encontrado');

    if (dados.tipo === 'DESCONSIDERACAO') {
      if (!dados.marcacaoId) throw new BadRequestException('Informe a marcação a desconsiderar');
      const m = await db.marcacao.findFirst({ where: { id: dados.marcacaoId, colaboradorId: colaborador.id } });
      if (!m) throw new NotFoundException('Marcação não encontrada');
      await garantirPeriodoAberto(db, colaborador.id, partesLocais(m.dataHora).data);
    } else if (!dados.dataHora) {
      throw new BadRequestException('Informe a data e hora da marcação incluída');
    } else {
      await garantirPeriodoAberto(db, colaborador.id, partesLocais(dados.dataHora).data);
    }

    const ajuste = await db.ajusteMarcacao.create({
      data: {
        colaboradorId: colaborador.id,
        tipo: dados.tipo,
        marcacaoId: dados.tipo === 'DESCONSIDERACAO' ? dados.marcacaoId : null,
        dataHora: dados.tipo === 'INCLUSAO' ? dados.dataHora : null,
        motivo: dados.motivo,
        autorId: u.sub,
      },
    });
    await this.auditoria.registrar(u, 'ajustar', 'marcacao', ajuste.id, dados, db);
    return ajuste;
  }

  /** Verifica a cadeia de hashes das marcações de uma empresa. */
  async verificarIntegridade(clienteId: string, empresaId: string) {
    const empresa = await this.prisma.empresa.findFirst({ where: { id: empresaId, clienteId } });
    if (!empresa) throw new NotFoundException('Empresa não encontrada');
    const marcacoes = await this.prisma.marcacao.findMany({
      where: { empresaId },
      orderBy: { nsr: 'asc' },
      include: { colaborador: { select: { cpf: true } } },
    });
    let anterior: string | null = null;
    for (const [i, m] of marcacoes.entries()) {
      const esperado = hashMarcacao({ hashAnterior: anterior, empresaId, nsr: m.nsr, cpf: m.colaborador.cpf, dataHora: m.dataHora });
      if (m.nsr !== i + 1 || m.hashAnterior !== anterior || m.hash !== esperado) {
        return { integra: false, total: marcacoes.length, falhaNoNsr: m.nsr };
      }
      anterior = m.hash;
    }
    return { integra: true, total: marcacoes.length };
  }
}
