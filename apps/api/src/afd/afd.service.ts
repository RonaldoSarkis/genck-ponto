import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { UsuarioLogado } from '../common/auth';
import { hashMarcacao } from '../marcacoes/integridade';
import { PrismaService } from '../prisma/prisma.service';
import { sha256 } from '../seguranca/cripto';
import { Aviso, decodificar, lerAfd, mascarar } from './parser';

/** Tolerância para relógios levemente adiantados. Marcações além disso no futuro são recusadas. */
const FUTURO_MAX_MS = 10 * 60_000;
const soDigitos = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '');

@Injectable()
export class AfdService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /**
   * Importa as marcações de um AFD para o equipamento indicado.
   * - O arquivo precisa ser do mesmo empregador (CNPJ/CPF) e do mesmo relógio (número de série).
   * - Cada registro entra uma única vez (NSR do relógio é único por equipamento), então reenviar
   *   o mesmo arquivo, ou um arquivo com período sobreposto, não duplica marcações.
   * - As marcações entram na cadeia de integridade da empresa como qualquer outra.
   */
  async importar(u: UsuarioLogado, equipamentoId: string, nomeArquivo: string, arquivo: Buffer) {
    const equipamento = await this.prisma.equipamento.findFirst({ where: { id: equipamentoId, empresa: { clienteId: u.clienteId } }, include: { empresa: true } });
    if (!equipamento) throw new NotFoundException('Equipamento não encontrado');
    if (!equipamento.ativo) throw new ForbiddenException('Equipamento inativo');
    if (!arquivo?.length) throw new BadRequestException('Arquivo vazio');

    const afd = lerAfd(decodificar(arquivo));
    if (!afd.cabecalho) throw new BadRequestException({ mensagem: 'Não é um AFD válido: cabeçalho (registro tipo 1) não encontrado', erros: afd.avisos.slice(0, 5).map((a) => ({ campo: `linha ${a.linha}`, mensagem: a.motivo })) });

    const cab = afd.cabecalho;
    if (cab.tipoEmpregador === '1' && soDigitos(cab.documentoEmpregador).slice(-14) !== soDigitos(equipamento.empresa.cnpj)) {
      throw new BadRequestException(`O arquivo é de outro empregador (CNPJ ${soDigitos(cab.documentoEmpregador).slice(-14)}), não de ${equipamento.empresa.razaoSocial}`);
    }
    const avisos: Aviso[] = [...afd.avisos];
    if (equipamento.numeroSerie) {
      if (soDigitos(cab.numeroSerie).replace(/^0+/, '') !== soDigitos(equipamento.numeroSerie).replace(/^0+/, '')) {
        throw new BadRequestException(`O arquivo é do relógio de série ${cab.numeroSerie}, não de "${equipamento.nome}" (série ${equipamento.numeroSerie})`);
      }
    } else {
      avisos.unshift({ linha: 1, motivo: `Equipamento sem número de série cadastrado; o arquivo é do relógio ${cab.numeroSerie}. Cadastre a série para que a conferência seja feita.` });
    }

    const colaboradores = await this.prisma.colaborador.findMany({ where: { empresaId: equipamento.empresaId }, select: { id: true, cpf: true, pis: true, ativo: true } });
    const porCpf = new Map(colaboradores.map((c) => [c.cpf, c]));
    const porPis = new Map(colaboradores.filter((c) => c.pis).map((c) => [soDigitos(c.pis), c]));

    const limiteFuturo = Date.now() + FUTURO_MAX_MS;
    let semColaborador = 0;
    let invalidas = afd.invalidas;
    const naoEncontrados = new Set<string>();
    const candidatas: Array<{ nsr: number; dataHora: Date; colaborador: { id: string; cpf: string } }> = [];
    const vistos = new Set<number>();
    for (const m of afd.marcacoes) {
      if (vistos.has(m.nsr)) {
        invalidas++;
        continue;
      }
      vistos.add(m.nsr);
      if (m.dataHora.getTime() > limiteFuturo) {
        invalidas++;
        avisos.push({ linha: m.linha, motivo: 'Marcação com data no futuro (relógio com data errada?)' });
        continue;
      }
      const doc = m.cpf ?? m.pis!;
      const c = m.cpf ? porCpf.get(m.cpf) : porPis.get(m.pis!);
      if (!c) {
        semColaborador++;
        if (!naoEncontrados.has(doc)) {
          naoEncontrados.add(doc);
          avisos.push({ linha: m.linha, motivo: `${m.cpf ? 'CPF' : 'PIS'} ${mascarar(doc)} não cadastrado nesta empresa` });
        }
        continue;
      }
      candidatas.push({ nsr: m.nsr, dataHora: m.dataHora, colaborador: c });
    }
    candidatas.sort((a, b) => a.dataHora.getTime() - b.dataHora.getTime() || a.nsr - b.nsr);

    const hashArquivo = sha256(arquivo);
    const resultado = await this.prisma.$transaction(
      async (tx) => {
        // Mesma trava do registro online: NSR interno e cadeia de hashes sem disputa.
        await tx.$queryRaw`SELECT id FROM empresas WHERE id = ${equipamento.empresaId} FOR UPDATE`;
        const existentes = new Set(
          (await tx.marcacao.findMany({ where: { equipamentoId, nsrOrigem: { in: candidatas.map((c) => c.nsr) } }, select: { nsrOrigem: true } })).map((m) => m.nsrOrigem),
        );
        const novas = candidatas.filter((c) => !existentes.has(c.nsr));
        const importacao = await tx.importacaoAfd.create({
          data: {
            empresaId: equipamento.empresaId,
            equipamentoId,
            autorId: u.sub,
            nomeArquivo: nomeArquivo.slice(0, 200),
            hashArquivo,
            layout: cab.layout,
            totalRegistros: afd.marcacoes.length + afd.invalidas,
            importadas: novas.length,
            duplicadas: candidatas.length - novas.length,
            semColaborador,
            invalidas,
            avisos: avisos.slice(0, 200) as unknown as Prisma.InputJsonValue,
          },
        });
        const ultima = await tx.marcacao.findFirst({ where: { empresaId: equipamento.empresaId }, orderBy: { nsr: 'desc' }, select: { nsr: true, hash: true } });
        let nsr = ultima?.nsr ?? 0;
        let hashAnterior = ultima?.hash ?? null;
        const linhas: Prisma.MarcacaoCreateManyInput[] = novas.map((c) => {
          nsr++;
          const hash = hashMarcacao({ hashAnterior, empresaId: equipamento.empresaId, nsr, cpf: c.colaborador.cpf, dataHora: c.dataHora });
          const linha = {
            empresaId: equipamento.empresaId,
            colaboradorId: c.colaborador.id,
            equipamentoId,
            nsr,
            nsrOrigem: c.nsr,
            importacaoId: importacao.id,
            dataHora: c.dataHora,
            origem: 'IMPORTACAO_AFD' as const,
            hashAnterior,
            hash,
          };
          hashAnterior = hash;
          return linha;
        });
        for (let i = 0; i < linhas.length; i += 5000) await tx.marcacao.createMany({ data: linhas.slice(i, i + 5000) });
        return importacao;
      },
      { timeout: 120_000 },
    );

    await this.auditoria.registrar(u, 'importar_afd', 'equipamento', equipamentoId, {
      importacao: resultado.id,
      arquivo: resultado.nomeArquivo,
      hash: hashArquivo,
      importadas: resultado.importadas,
    });
    return this.resumo(resultado);
  }

  async listar(u: UsuarioLogado, equipamentoId?: string) {
    const lista = await this.prisma.importacaoAfd.findMany({
      where: { empresa: { clienteId: u.clienteId }, equipamentoId },
      orderBy: { criadoEm: 'desc' },
      take: 50,
      include: { equipamento: { select: { nome: true } }, autor: { select: { nome: true } } },
    });
    return lista.map((i) => ({ ...this.resumo(i), equipamento: i.equipamento.nome, autor: i.autor.nome }));
  }

  private resumo(i: { id: string; nomeArquivo: string; hashArquivo: string; layout: string; totalRegistros: number; importadas: number; duplicadas: number; semColaborador: number; invalidas: number; avisos: Prisma.JsonValue; criadoEm: Date }) {
    return {
      id: i.id,
      nomeArquivo: i.nomeArquivo,
      hashArquivo: i.hashArquivo,
      layout: i.layout,
      totalRegistros: i.totalRegistros,
      importadas: i.importadas,
      duplicadas: i.duplicadas,
      semColaborador: i.semColaborador,
      invalidas: i.invalidas,
      avisos: (i.avisos ?? []) as unknown as Aviso[],
      criadoEm: i.criadoEm,
    };
  }
}
