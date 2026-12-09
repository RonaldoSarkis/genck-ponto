import { BadRequestException, Controller, Get, Header, NotFoundException, Param, ParseUUIDPipe, Query, Res, StreamableFile } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import { diasEntre } from '../apuracao/ferias';
import { hhmmParaMin, partesLocais } from '../apuracao/tempo';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { CartaoService } from '../cartao/cartao.service';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { config } from '../seguranca/config';
import { Aej, gerarAej, gerarAfdRepP, RegistroRepP } from './portaria671';

const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use AAAA-MM-DD');
const periodo = (max: number) =>
  z
    .object({ inicio: data, fim: data })
    .refine((p) => p.fim >= p.inicio, { message: 'Período inválido', path: ['fim'] })
    .refine((p) => diasEntre(p.inicio, p.fim) <= max, { message: `Período de no máximo ${max} dias`, path: ['fim'] });
const AfdSchema = periodo(366);
const AejSchema = periodo(62);

const VERSAO = '0.2.0';
/** Colaboradores por AEJ (o cálculo é feito um a um). */
const MAX_COLABORADORES = 1000;

/** Arquivos da Portaria 671 para a fiscalização: AFD do REP-P e AEJ. */
@Controller('arquivos-fiscais')
@Perfis('ADMIN', 'GESTOR')
export class ArquivosFiscaisController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cartao: CartaoService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** Situação da configuração legal (registro INPI e desenvolvedor), para a tela avisar o que falta. */
  @Get('configuracao')
  configuracao() {
    const c = config();
    return { inpi: !!c.REP_P_INPI, desenvolvedor: !!c.DESENVOLVEDOR_DOC && !!c.DESENVOLVEDOR_EMAIL };
  }

  /** AFD das marcações feitas pelo próprio sistema (REP-P: aplicativo e navegador). */
  @Get('afd/:empresaId')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  async afd(@Usuario() u: UsuarioLogado, @Param('empresaId', new ParseUUIDPipe()) empresaId: string, @Query(new ZodPipe(AfdSchema)) p: z.infer<typeof AfdSchema>, @Res({ passthrough: true }) res: Response) {
    const empresa = await this.empresa(u, empresaId);
    // O hash de cada registro depende do anterior: a cadeia é refeita desde a primeira marcação do REP-P.
    const marcacoes = await this.prisma.marcacao.findMany({
      where: { empresaId, origem: { in: ['APP', 'WEB'] }, dataHora: { lte: new Date(`${p.fim}T23:59:59-03:00`) } },
      orderBy: { nsr: 'asc' },
      select: { nsr: true, dataHora: true, criadoEm: true, origem: true, colaborador: { select: { cpf: true } } },
    });
    const registros: RegistroRepP[] = marcacoes.map((m) => ({
      nsr: m.nsr,
      dataHora: m.dataHora,
      cpf: m.colaborador.cpf,
      gravadoEm: m.criadoEm,
      coletor: m.origem === 'APP' ? '01' : '02',
      offline: false,
    }));
    const c = config();
    const texto = gerarAfdRepP({
      empregador: { documento: empresa.cnpj, razaoSocial: empresa.razaoSocial },
      inpi: c.REP_P_INPI,
      desenvolvedor: { documento: c.DESENVOLVEDOR_DOC, nome: c.DESENVOLVEDOR_NOME, email: c.DESENVOLVEDOR_EMAIL },
      inicio: p.inicio,
      fim: p.fim,
      geradoEm: new Date(),
      registros,
    });
    await this.auditoria.registrar(u, 'exportar_afd', 'empresa', empresaId, p);
    return this.arquivo(res, texto, `AFD_REP-P_${empresa.cnpj}_${p.inicio}_${p.fim}.txt`);
  }

  @Get('aej/:empresaId')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  async aej(@Usuario() u: UsuarioLogado, @Param('empresaId', new ParseUUIDPipe()) empresaId: string, @Query(new ZodPipe(AejSchema)) p: z.infer<typeof AejSchema>, @Res({ passthrough: true }) res: Response) {
    const empresa = await this.empresa(u, empresaId);
    if (p.fim >= partesLocais(new Date()).data) throw new BadRequestException('O AEJ cobre dias já encerrados: escolha um fim anterior a hoje');
    const colaboradores = await this.prisma.colaborador.findMany({
      where: { empresaId, admissao: { lte: new Date(`${p.fim}T00:00:00Z`) }, OR: [{ demissao: null }, { demissao: { gte: new Date(`${p.inicio}T00:00:00Z`) } }] },
      orderBy: { nome: 'asc' },
      include: { horario: { include: { dias: true } } },
      take: MAX_COLABORADORES + 1,
    });
    if (colaboradores.length > MAX_COLABORADORES) throw new BadRequestException(`Mais de ${MAX_COLABORADORES} colaboradores: gere por partes`);

    // REPs: 1 = o próprio sistema (REP-P); depois os relógios cadastrados.
    const equipamentos = await this.prisma.equipamento.findMany({ where: { empresaId }, orderBy: { id: 'asc' } });
    const c = config();
    const reps: Aej['reps'] = [{ id: 1, tipo: 3, numero: c.REP_P_INPI }];
    const repDoEquip = new Map<string, number>();
    equipamentos.forEach((e, i) => {
      repDoEquip.set(e.id, i + 2);
      reps.push({ id: i + 2, tipo: e.tipo === 'REP_C' ? 1 : e.tipo === 'REP_A' ? 2 : 3, numero: e.numeroSerie ?? undefined });
    });
    const origens = new Map(
      (
        await this.prisma.marcacao.findMany({
          where: { empresaId, dataHora: { gte: new Date(`${p.inicio}T00:00:00-03:00`), lte: new Date(`${p.fim}T23:59:59-03:00`) } },
          select: { id: true, origem: true, equipamentoId: true },
        })
      ).map((m) => [m.id, m.equipamentoId ? repDoEquip.get(m.equipamentoId) : m.origem === 'APP' || m.origem === 'WEB' ? 1 : undefined]),
    );

    const horarios = new Map<string, Aej['horarios'][number]>();
    const codigoDoDia = (h: (typeof colaboradores)[number]['horario'], diaSemana: number) => {
      if (!h) return undefined;
      const util = h.dias.filter((d) => !d.folga && d.entrada1 && d.saida1);
      const d = util.find((x) => x.diaSemana === diaSemana) ?? util[0];
      if (!d) return undefined;
      const codigo = `${h.id.slice(0, 8)}-${d.diaSemana}`;
      if (!horarios.has(codigo)) {
        const pares: Array<[string, string]> = [[d.entrada1!, d.saida1!]];
        if (d.entrada2 && d.saida2) pares.push([d.entrada2, d.saida2]);
        const duracao = pares.reduce((t, [e, s]) => t + ((hhmmParaMin(s) - hhmmParaMin(e) + 1440) % 1440), 0);
        horarios.set(codigo, { codigo, duracaoMin: duracao, pares });
      }
      return codigo;
    };

    const vinculos: Aej['vinculos'] = [];
    const marcacoes: Aej['marcacoes'] = [];
    const ausencias: Aej['ausencias'] = [];
    for (const [i, col] of colaboradores.entries()) {
      const vinculo = i + 1;
      vinculos.push({ id: vinculo, cpf: col.cpf, nome: col.nome });
      const cartao = await this.cartao.gerar(u.clienteId, col.id, p.inicio, p.fim);
      for (const d of cartao.dias) {
        const validas = d.marcacoes.filter((m) => !m.desconsiderada);
        validas.forEach((m, k) => {
          const entrada = k % 2 === 0;
          marcacoes.push({
            vinculo,
            dataHora: new Date(`${d.data}T${m.hora}:00-03:00`),
            rep: m.tipo === 'ORIGINAL' ? origens.get(m.id) : undefined,
            tipo: entrada ? 'E' : 'S',
            seq: Math.floor(k / 2) + 1,
            fonte: m.tipo === 'ORIGINAL' ? 'O' : 'I',
            horario: entrada && k === 0 ? codigoDoDia(col.horario, d.diaSemana) : undefined,
            motivo: m.tipo === 'INCLUIDA' ? m.motivo : undefined,
          });
        });
        for (const m of d.marcacoes.filter((x) => x.desconsiderada)) {
          marcacoes.push({ vinculo, dataHora: new Date(`${d.data}T${m.hora}:00-03:00`), rep: origens.get(m.id), tipo: 'D', seq: 0, fonte: 'O', motivo: m.motivo ?? 'Desconsiderada' });
        }
        if (d.apuracao.situacao === 'FOLGA') ausencias.push({ vinculo, tipo: 1, data: d.data });
        if (d.apuracao.situacao === 'FALTA') ausencias.push({ vinculo, tipo: 2, data: d.data });
        if (d.banco?.creditoMin) ausencias.push({ vinculo, tipo: 3, data: d.data, minutos: d.banco.creditoMin, movimentoBanco: 1 });
        if (d.banco?.debitoMin) ausencias.push({ vinculo, tipo: 3, data: d.data, minutos: d.banco.debitoMin, movimentoBanco: 2 });
      }
    }
    marcacoes.sort((a, b) => a.vinculo - b.vinculo || a.dataHora.getTime() - b.dataHora.getTime());

    const texto = gerarAej({
      empregador: { documento: empresa.cnpj, razaoSocial: empresa.razaoSocial },
      inicio: p.inicio,
      fim: p.fim,
      geradoEm: new Date(),
      reps,
      vinculos,
      horarios: [...horarios.values()],
      marcacoes,
      ausencias,
      programa: { nome: 'Genck Ponto', versao: VERSAO, desenvolvedor: { documento: c.DESENVOLVEDOR_DOC, nome: c.DESENVOLVEDOR_NOME, email: c.DESENVOLVEDOR_EMAIL } },
    });
    await this.auditoria.registrar(u, 'exportar_aej', 'empresa', empresaId, p);
    return this.arquivo(res, texto, `AEJ_${empresa.cnpj}_${p.inicio}_${p.fim}.txt`);
  }

  private async empresa(u: UsuarioLogado, id: string) {
    const e = await this.prisma.empresa.findFirst({ where: { id, clienteId: u.clienteId } });
    if (!e) throw new NotFoundException('Empresa não encontrada');
    return e;
  }

  /** ISO-8859-1, como pede a Portaria. O nome do arquivo só tem dígitos, letras e hífen. */
  private arquivo(res: Response, texto: string, nome: string) {
    res.setHeader('Content-Type', 'text/plain; charset=ISO-8859-1');
    res.setHeader('Content-Disposition', `attachment; filename="${nome.replace(/[^A-Za-z0-9._-]/g, '_')}"`);
    return new StreamableFile(Buffer.from(texto, 'latin1'));
  }
}
