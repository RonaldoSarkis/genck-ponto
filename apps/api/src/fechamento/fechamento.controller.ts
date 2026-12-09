import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import type { Request } from 'express';
import { z } from 'zod';
import { diasEntre } from '../apuracao/ferias';
import { partesLocais } from '../apuracao/tempo';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { CartaoService } from '../cartao/cartao.service';
import { contextoDe, Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { NotificacoesService } from '../notificacoes/notificacoes';
import { PrismaService } from '../prisma/prisma.service';
import { EventosSegurancaService } from '../seguranca/eventos.service';
import { hashDe } from './json-canonico';

const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use AAAA-MM-DD');
const PeriodoSchema = z
  .object({ empresaId: z.string().uuid(), inicio: data, fim: data })
  .refine((p) => p.fim >= p.inicio, { message: 'Período inválido', path: ['fim'] })
  .refine((p) => diasEntre(p.inicio, p.fim) <= 62, { message: 'Feche no máximo 62 dias por vez', path: ['fim'] });
const ListaSchema = z.object({ empresaId: z.string().uuid().optional() });
const MotivoSchema = z.object({ motivo: z.string().trim().min(5, 'Explique o motivo (mínimo de 5 caracteres)').max(300) });
const AssinaturaSchema = z.object({ senha: z.string().min(1).max(200) });

const dia = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const br = (d: Date | string) => (typeof d === 'string' ? d : iso(d)).split('-').reverse().join('/');

/** Proteção contra adivinhar a senha pela assinatura: 5 erros em 15 minutos bloqueiam. */
const MAX_FALHAS_ASSINATURA = 5;
/** Colaboradores por fechamento (o cálculo é feito um a um). */
const MAX_COLABORADORES = 1000;

@Controller('fechamentos')
export class FechamentoController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cartao: CartaoService,
    private readonly auditoria: AuditoriaService,
    private readonly notificacoes: NotificacoesService,
    private readonly eventos: EventosSegurancaService,
  ) {}

  // ---------- Colaborador ----------

  @Get('meus-espelhos')
  @Perfis('ADMIN', 'GESTOR', 'COLABORADOR')
  meusEspelhos(@Usuario() u: UsuarioLogado) {
    if (!u.colaboradorId) throw new ForbiddenException('Seu usuário não está vinculado a um colaborador');
    return this.prisma.espelhoPonto.findMany({
      where: { colaboradorId: u.colaboradorId },
      orderBy: { criadoEm: 'desc' },
      take: 60,
      select: { id: true, status: true, criadoEm: true, respondidoEm: true, contestacao: true, fechamento: { select: { inicio: true, fim: true, reabertoEm: true } } },
    });
  }

  @Get('meus-espelhos/:id')
  @Perfis('ADMIN', 'GESTOR', 'COLABORADOR')
  async meuEspelho(@Usuario() u: UsuarioLogado, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.completo(await this.doColaborador(u, id));
  }

  /** Assinatura eletrônica: confirma a identidade pedindo a senha de novo e guarda hash, data, IP e navegador. */
  @Post('meus-espelhos/:id/assinar')
  @Perfis('ADMIN', 'GESTOR', 'COLABORADOR')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async assinar(@Req() req: Request, @Usuario() u: UsuarioLogado, @Param('id', new ParseUUIDPipe()) id: string, @Body(new ZodPipe(AssinaturaSchema)) dados: z.infer<typeof AssinaturaSchema>) {
    const e = await this.doColaborador(u, id);
    this.exigirPendente(e);
    const ctx = contextoDe(req);
    const falhas = await this.prisma.eventoSeguranca.count({
      where: { tipo: 'ASSINATURA_FALHOU', usuarioId: u.sub, criadoEm: { gte: new Date(Date.now() - 15 * 60_000) } },
    });
    if (falhas >= MAX_FALHAS_ASSINATURA) throw new HttpException('Muitas tentativas. Aguarde 15 minutos.', HttpStatus.TOO_MANY_REQUESTS);
    const usuario = await this.prisma.usuario.findUniqueOrThrow({ where: { id: u.sub }, select: { senhaHash: true } });
    if (!(await argon2.verify(usuario.senhaHash, dados.senha))) {
      await this.eventos.registrar('ASSINATURA_FALHOU', ctx, { usuarioId: u.sub, clienteId: u.clienteId });
      throw new UnauthorizedException('Senha incorreta');
    }
    if (hashDe(e.dados) !== e.hash) throw new ConflictException('O conteúdo do espelho não confere com o registrado. Avise o RH.');
    await this.prisma.espelhoPonto.update({
      where: { id },
      data: { status: 'ASSINADO', respondidoEm: new Date(), ip: ctx.ip ?? null, userAgent: ctx.userAgent?.slice(0, 300) ?? null },
    });
    await this.auditoria.registrar(u, 'assinar', 'espelho_ponto', id, { hash: e.hash });
    return { status: 'ASSINADO', hash: e.hash };
  }

  @Post('meus-espelhos/:id/contestar')
  @Perfis('ADMIN', 'GESTOR', 'COLABORADOR')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async contestar(@Req() req: Request, @Usuario() u: UsuarioLogado, @Param('id', new ParseUUIDPipe()) id: string, @Body(new ZodPipe(MotivoSchema)) dados: z.infer<typeof MotivoSchema>) {
    const e = await this.doColaborador(u, id);
    this.exigirPendente(e);
    const ctx = contextoDe(req);
    await this.prisma.espelhoPonto.update({
      where: { id },
      data: { status: 'CONTESTADO', respondidoEm: new Date(), contestacao: dados.motivo, ip: ctx.ip ?? null, userAgent: ctx.userAgent?.slice(0, 300) ?? null },
    });
    await this.auditoria.registrar(u, 'contestar', 'espelho_ponto', id);
    const nome = (e.dados as { colaborador?: { nome?: string } }).colaborador?.nome ?? 'Um colaborador';
    await this.notificacoes.avisar(await this.notificacoes.gestoresDo(u.clienteId, u.sub), {
      titulo: 'Espelho contestado',
      texto: `${nome} contestou o espelho de ${br(e.fechamento.inicio)} a ${br(e.fechamento.fim)}.`,
      link: `/fechamentos/${e.fechamentoId}`,
    });
    return { status: 'CONTESTADO' };
  }

  // ---------- Gestão ----------

  @Get()
  @Perfis('ADMIN', 'GESTOR')
  async listar(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(ListaSchema)) q: z.infer<typeof ListaSchema>) {
    const lista = await this.prisma.fechamentoPeriodo.findMany({
      where: { empresa: { clienteId: u.clienteId }, ...(q.empresaId ? { empresaId: q.empresaId } : {}) },
      orderBy: [{ inicio: 'desc' }, { fechadoEm: 'desc' }],
      take: 100,
      include: { empresa: { select: { razaoSocial: true } }, fechadoPor: { select: { nome: true } }, reabertoPor: { select: { nome: true } } },
    });
    const contagem = await this.prisma.espelhoPonto.groupBy({ by: ['fechamentoId', 'status'], where: { fechamentoId: { in: lista.map((f) => f.id) } }, _count: true });
    return lista.map((f) => {
      const n = (s: string) => contagem.find((c) => c.fechamentoId === f.id && c.status === s)?._count ?? 0;
      return { ...f, espelhos: { pendentes: n('PENDENTE'), assinados: n('ASSINADO'), contestados: n('CONTESTADO') } };
    });
  }

  /** O que vai entrar no fechamento e o que ainda precisa de atenção. */
  @Get('previa')
  @Perfis('ADMIN', 'GESTOR')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async previa(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(PeriodoSchema)) p: z.infer<typeof PeriodoSchema>) {
    const { colaboradores } = await this.validarPeriodo(u, p);
    const pendentes = await this.prisma.solicitacao.groupBy({
      by: ['colaboradorId'],
      where: { status: 'PENDENTE', colaboradorId: { in: colaboradores.map((c) => c.id) } },
      _count: true,
    });
    const itens = [];
    for (const c of colaboradores) {
      const cartao = await this.cartao.gerar(u.clienteId, c.id, p.inicio, p.fim);
      itens.push({
        id: c.id,
        nome: c.nome,
        inconsistencias: cartao.totais.inconsistencias,
        faltas: cartao.totais.faltas,
        solicitacoesPendentes: pendentes.find((x) => x.colaboradorId === c.id)?._count ?? 0,
      });
    }
    return { colaboradores: itens };
  }

  @Post()
  @Perfis('ADMIN', 'GESTOR')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async fechar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(PeriodoSchema)) p: z.infer<typeof PeriodoSchema>) {
    const { empresa, colaboradores } = await this.validarPeriodo(u, p);
    const inicioLeitura = new Date();

    // Monta os espelhos antes de abrir a transação (leitura pesada).
    const espelhos: Array<{ colaboradorId: string; dados: Record<string, unknown>; hash: string }> = [];
    for (const c of colaboradores) {
      const cartao = await this.cartao.gerar(u.clienteId, c.id, p.inicio, p.fim);
      const banco = cartao.bancoDeHoras ? await this.cartao.saldoBanco(u.clienteId, c.id, p.fim) : null;
      const dados = {
        versao: 1,
        empresa: cartao.empresa,
        colaborador: cartao.colaborador,
        periodo: cartao.periodo,
        dias: cartao.dias.map((d) => ({
          data: d.data,
          diaSemana: d.diaSemana,
          feriado: d.feriado,
          afastamento: d.afastamento?.tipo ?? null,
          marcacoes: d.marcacoes.map((m) => ({ hora: m.hora, tipo: m.tipo, nsr: m.nsr ?? null, desconsiderada: m.desconsiderada, motivo: m.motivo ?? null })),
          abonos: d.abonos.map((a) => ({ justificativa: a.justificativa, inicio: a.inicio, fim: a.fim })),
          apuracao: {
            situacao: d.apuracao.situacao,
            previstoMin: d.apuracao.previstoMin,
            trabalhadoMin: d.apuracao.trabalhadoMin,
            abonadoMin: d.apuracao.abonadoMin,
            extrasMin: d.apuracao.extrasMin,
            debitoMin: d.apuracao.debitoMin,
            noturnoReduzidoMin: d.apuracao.noturnoReduzidoMin,
          },
          banco: d.banco,
        })),
        totais: cartao.totais,
        bancoDeHoras: banco && banco.possuiBanco ? { regra: banco.regra.nome, saldoMin: banco.saldoMin, vencidoMin: banco.vencidoMin } : null,
      };
      espelhos.push({ colaboradorId: c.id, dados, hash: hashDe(dados) });
    }

    const fechamento = await this.prisma.$transaction(async (tx) => {
      // Bloqueia, só durante a gravação, inclusões e alterações que mudam a apuração.
      await tx.$executeRaw`LOCK TABLE ajustes_marcacao, abonos, afastamentos, lancamentos_banco IN SHARE ROW EXCLUSIVE MODE`;
      await this.semSobreposicao(tx, p.empresaId, p.inicio, p.fim);
      const ids = colaboradores.map((c) => c.id);
      const desde = { gte: inicioLeitura };
      const mudou =
        (await tx.ajusteMarcacao.count({ where: { colaboradorId: { in: ids }, criadoEm: desde } })) +
        (await tx.abono.count({ where: { colaboradorId: { in: ids }, OR: [{ criadoEm: desde }, { canceladoEm: desde }] } })) +
        (await tx.afastamento.count({ where: { colaboradorId: { in: ids }, OR: [{ criadoEm: desde }, { canceladoEm: desde }] } })) +
        (await tx.lancamentoBanco.count({ where: { colaboradorId: { in: ids }, OR: [{ criadoEm: desde }, { canceladoEm: desde }] } }));
      if (mudou) throw new ConflictException('Houve alterações no ponto enquanto o fechamento era calculado. Tente de novo.');

      const f = await tx.fechamentoPeriodo.create({ data: { empresaId: p.empresaId, inicio: dia(p.inicio), fim: dia(p.fim), fechadoPorId: u.sub } });
      await tx.espelhoPonto.createMany({ data: espelhos.map((e) => ({ ...e, dados: e.dados as unknown as Prisma.InputJsonValue, fechamentoId: f.id })) });
      await this.auditoria.registrar(u, 'fechar', 'fechamento_periodo', f.id, { empresaId: p.empresaId, inicio: p.inicio, fim: p.fim, espelhos: espelhos.length }, tx);
      const usuarios = await tx.usuario.findMany({ where: { colaboradorId: { in: ids }, ativo: true }, select: { id: true } });
      await this.notificacoes.avisar(
        usuarios.map((x) => x.id),
        { titulo: 'Espelho de ponto disponível', texto: `Confira e assine seu espelho de ${br(p.inicio)} a ${br(p.fim)}.`, link: '/meus-espelhos' },
        tx,
      );
      return f;
    });
    return { ...fechamento, espelhos: espelhos.length, empresa: empresa.razaoSocial };
  }

  @Get('espelhos/:id')
  @Perfis('ADMIN', 'GESTOR')
  async espelho(@Usuario() u: UsuarioLogado, @Param('id', new ParseUUIDPipe()) id: string) {
    const e = await this.prisma.espelhoPonto.findFirst({ where: { id, colaborador: { empresa: { clienteId: u.clienteId } } }, include: { fechamento: true } });
    if (!e) throw new NotFoundException('Espelho não encontrado');
    return this.completo(e);
  }

  @Get(':id')
  @Perfis('ADMIN', 'GESTOR')
  async detalhe(@Usuario() u: UsuarioLogado, @Param('id', new ParseUUIDPipe()) id: string) {
    const f = await this.prisma.fechamentoPeriodo.findFirst({
      where: { id, empresa: { clienteId: u.clienteId } },
      include: {
        empresa: { select: { razaoSocial: true } },
        fechadoPor: { select: { nome: true } },
        reabertoPor: { select: { nome: true } },
        espelhos: {
          select: { id: true, status: true, respondidoEm: true, contestacao: true, hash: true, colaborador: { select: { id: true, nome: true, matricula: true } } },
          orderBy: { colaborador: { nome: 'asc' } },
        },
      },
    });
    if (!f) throw new NotFoundException('Fechamento não encontrado');
    return f;
  }

  /** Reabre para correção. Os espelhos já gerados ficam guardados como histórico. */
  @Post(':id/reabrir')
  @Perfis('ADMIN')
  async reabrir(@Usuario() u: UsuarioLogado, @Param('id', new ParseUUIDPipe()) id: string, @Body(new ZodPipe(MotivoSchema)) dados: z.infer<typeof MotivoSchema>) {
    const f = await this.prisma.fechamentoPeriodo.findFirst({ where: { id, empresa: { clienteId: u.clienteId } } });
    if (!f) throw new NotFoundException('Fechamento não encontrado');
    const n = await this.prisma.fechamentoPeriodo.updateMany({ where: { id, reabertoEm: null }, data: { reabertoEm: new Date(), reabertoPorId: u.sub, motivoReabertura: dados.motivo } });
    if (!n.count) throw new ConflictException('Este período já foi reaberto');
    await this.auditoria.registrar(u, 'reabrir', 'fechamento_periodo', id, { motivo: dados.motivo });
    return { id, reaberto: true };
  }

  // ---------- Apoio ----------

  private async validarPeriodo(u: UsuarioLogado, p: z.infer<typeof PeriodoSchema>) {
    const empresa = await this.prisma.empresa.findFirst({ where: { id: p.empresaId, clienteId: u.clienteId } });
    if (!empresa) throw new NotFoundException('Empresa não encontrada');
    if (p.fim >= partesLocais(new Date()).data) throw new BadRequestException('Só é possível fechar dias que já terminaram');
    await this.semSobreposicao(this.prisma, p.empresaId, p.inicio, p.fim);
    const colaboradores = await this.prisma.colaborador.findMany({
      where: { empresaId: p.empresaId, admissao: { lte: dia(p.fim) }, OR: [{ demissao: null }, { demissao: { gte: dia(p.inicio) } }] },
      orderBy: { nome: 'asc' },
      select: { id: true, nome: true },
      take: MAX_COLABORADORES + 1,
    });
    if (colaboradores.length > MAX_COLABORADORES) throw new BadRequestException(`Empresa com mais de ${MAX_COLABORADORES} colaboradores: feche por partes`);
    if (!colaboradores.length) throw new BadRequestException('Nenhum colaborador no período');
    return { empresa, colaboradores };
  }

  private async semSobreposicao(db: Prisma.TransactionClient, empresaId: string, inicio: string, fim: string) {
    const f = await db.fechamentoPeriodo.findFirst({ where: { empresaId, reabertoEm: null, inicio: { lte: dia(fim) }, fim: { gte: dia(inicio) } } });
    if (f) throw new ConflictException(`Já existe um fechamento de ${br(f.inicio)} a ${br(f.fim)}. Reabra-o antes de fechar de novo.`);
  }

  private async doColaborador(u: UsuarioLogado, id: string) {
    if (!u.colaboradorId) throw new ForbiddenException('Seu usuário não está vinculado a um colaborador');
    const e = await this.prisma.espelhoPonto.findFirst({ where: { id, colaboradorId: u.colaboradorId }, include: { fechamento: true } });
    if (!e) throw new NotFoundException('Espelho não encontrado');
    return e;
  }

  private exigirPendente(e: { status: string; fechamento: { reabertoEm: Date | null } }) {
    if (e.fechamento.reabertoEm) throw new ConflictException('Este período foi reaberto: aguarde o novo espelho');
    if (e.status !== 'PENDENTE') throw new ConflictException('Este espelho já foi respondido');
  }

  private completo(e: Prisma.EspelhoPontoGetPayload<{ include: { fechamento: true } }>) {
    return {
      id: e.id,
      status: e.status,
      criadoEm: e.criadoEm,
      respondidoEm: e.respondidoEm,
      contestacao: e.contestacao,
      hash: e.hash,
      // Confere na hora se o conteúdo guardado ainda bate com o hash do fechamento.
      integro: hashDe(e.dados) === e.hash,
      substituido: !!e.fechamento.reabertoEm,
      dados: e.dados,
    };
  }
}
