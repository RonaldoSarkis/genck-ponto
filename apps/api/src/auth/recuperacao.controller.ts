import { BadRequestException, Body, Controller, Get, HttpCode, Logger, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import * as argon2 from 'argon2';
import type { Request } from 'express';
import { z } from 'zod';
import { contextoDe, Publico } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { config } from '../seguranca/config';
import { sha256, tokenAleatorio } from '../seguranca/cripto';
import { EmailService } from '../seguranca/email.service';
import { Contexto, EventosSegurancaService } from '../seguranca/eventos.service';
import { problemasDaSenha, SENHA_MAX } from '../seguranca/senha';
import { SessoesService } from '../seguranca/sessoes.service';
import { ARGON2 } from './auth.controller';

export const VALIDADE_MINUTOS = 30;
const MAX_PEDIDOS_POR_HORA = 3;
const RESPOSTA = { mensagem: 'Se este e-mail tiver acesso ao Genck Ponto, enviaremos um link para criar uma senha nova. Confira também a caixa de spam.' };

const PedidoSchema = z.object({ email: z.string().trim().toLowerCase().pipe(z.email('Digite um e-mail válido').max(254)) });
const ConfirmarSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{40,64}$/, 'Link inválido'),
  novaSenha: z.string().min(1, 'Campo obrigatório').max(SENHA_MAX + 1),
});

const escapar = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * "Esqueci minha senha" por e-mail.
 * - A resposta é sempre a mesma, exista ou não o e-mail (não revela quem tem acesso).
 * - O link leva um token aleatório de 256 bits, de uso único, que vale 30 minutos; só o hash fica no banco.
 * - O token vai no fragmento da URL (#), que o navegador não envia a servidores nem em Referer.
 * - Trocar a senha encerra todas as sessões. O MFA continua sendo exigido no próximo login.
 */
@Controller('auth/recuperar')
export class RecuperacaoController {
  private readonly log = new Logger('Recuperacao');

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly eventos: EventosSegurancaService,
    private readonly sessoes: SessoesService,
  ) {}

  /** Diz ao painel se a recuperação por e-mail está ligada (para mostrar ou não o link). */
  @Publico()
  @Get()
  opcoes() {
    return { recuperacaoPorEmail: this.email.ligado };
  }

  @Publico()
  @Post()
  @HttpCode(202)
  @Throttle({ default: { limit: Number(process.env.LIMITE_RECUPERACAO_POR_MINUTO ?? 3), ttl: 60_000 } })
  pedir(@Req() req: Request, @Body(new ZodPipe(PedidoSchema)) { email }: z.infer<typeof PedidoSchema>) {
    if (!this.email.ligado) throw new BadRequestException('A recuperação por e-mail não está ativada. Peça ao administrador uma senha provisória.');
    // O trabalho segue depois da resposta: o tempo de resposta não revela se o e-mail existe.
    void this.processarPedido(email, contextoDe(req)).catch((e) => this.log.error(`Falha no pedido de recuperação: ${e instanceof Error ? e.name : 'erro'}`));
    return RESPOSTA;
  }

  private async processarPedido(email: string, ctx: Contexto) {
    const usuario = await this.prisma.usuario.findUnique({ where: { email } });
    if (!usuario?.ativo) {
      await this.eventos.registrar('RECUPERACAO_SOLICITADA', ctx, { detalhes: { resultado: usuario ? 'inativo' : 'inexistente' } });
      return;
    }
    const recentes = await this.prisma.redefinicaoSenha.count({ where: { usuarioId: usuario.id, criadoEm: { gte: new Date(Date.now() - 3600_000) } } });
    if (recentes >= MAX_PEDIDOS_POR_HORA) {
      await this.eventos.registrar('RECUPERACAO_SOLICITADA', ctx, { usuarioId: usuario.id, clienteId: usuario.clienteId, detalhes: { resultado: 'limite_por_hora' } });
      return;
    }
    const token = tokenAleatorio(32);
    // Um link novo invalida os anteriores ainda não usados.
    await this.prisma.$transaction([
      this.prisma.redefinicaoSenha.updateMany({ where: { usuarioId: usuario.id, usadoEm: null }, data: { usadoEm: new Date() } }),
      this.prisma.redefinicaoSenha.create({
        data: { usuarioId: usuario.id, tokenHash: sha256(token), expiraEm: new Date(Date.now() + VALIDADE_MINUTOS * 60_000), ip: ctx.ip },
      }),
    ]);
    await this.eventos.registrar('RECUPERACAO_SOLICITADA', ctx, { usuarioId: usuario.id, clienteId: usuario.clienteId, detalhes: { resultado: 'enviado' } });

    const link = `${config().APP_URL!.replace(/\/$/, '')}/redefinir-senha#t=${token}`;
    const nome = usuario.nome.split(' ')[0];
    const texto = [
      `Olá, ${nome}.`,
      '',
      'Recebemos um pedido para criar uma senha nova no Genck Ponto. Para continuar, abra o link abaixo:',
      link,
      '',
      `O link vale por ${VALIDADE_MINUTOS} minutos e funciona uma única vez.`,
      'Se não foi você, ignore este e-mail: sua senha atual continua valendo. Se receber pedidos que não fez, avise o administrador.',
      '',
      'A Genck nunca pede sua senha nem códigos de verificação por e-mail, telefone ou WhatsApp.',
      '',
      'Genck Soluções',
    ].join('\n');
    const html = `<div style="font-family:Arial,sans-serif;max-width:520px;color:#0A1725">
<p>Olá, ${escapar(nome)}.</p>
<p>Recebemos um pedido para criar uma senha nova no <strong>Genck Ponto</strong>.</p>
<p><a href="${escapar(link)}" style="display:inline-block;background:#2044D6;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:bold">Criar senha nova</a></p>
<p style="color:#4C5969;font-size:13px">O link vale por ${VALIDADE_MINUTOS} minutos e funciona uma única vez. Se não foi você, ignore este e-mail: sua senha atual continua valendo.</p>
<p style="color:#4C5969;font-size:13px">A Genck nunca pede sua senha nem códigos de verificação por e-mail, telefone ou WhatsApp.</p>
<p style="color:#4C5969;font-size:13px">Genck Soluções</p>
</div>`;
    await this.email.enviar(usuario.email, 'Genck Ponto: criar senha nova', texto, html);
  }

  @Publico()
  @Post('confirmar')
  @HttpCode(204)
  @Throttle({ default: { limit: Number(process.env.LIMITE_RECUPERACAO_POR_MINUTO ?? 3) + 2, ttl: 60_000 } })
  async confirmar(@Req() req: Request, @Body(new ZodPipe(ConfirmarSchema)) dados: z.infer<typeof ConfirmarSchema>) {
    const ctx = contextoDe(req);
    const tokenHash = sha256(dados.token);
    const pedido = await this.prisma.redefinicaoSenha.findUnique({ where: { tokenHash }, include: { usuario: true } });
    if (!pedido || pedido.usadoEm || pedido.expiraEm < new Date() || !pedido.usuario.ativo) {
      await this.eventos.registrar('RECUPERACAO_INVALIDA', ctx, { usuarioId: pedido?.usuarioId, clienteId: pedido?.usuario.clienteId });
      throw new BadRequestException('Este link é inválido ou expirou. Peça um novo na tela de login.');
    }
    const u = pedido.usuario;
    const problemas = problemasDaSenha(dados.novaSenha, { email: u.email, nome: u.nome });
    if (problemas.length) throw new BadRequestException({ mensagem: problemas[0], erros: problemas.map((mensagem) => ({ campo: 'novaSenha', mensagem })) });

    // Consome o link de forma atômica: dois envios simultâneos não usam o mesmo token.
    const consumo = await this.prisma.redefinicaoSenha.updateMany({ where: { id: pedido.id, usadoEm: null }, data: { usadoEm: new Date() } });
    if (consumo.count !== 1) throw new BadRequestException('Este link é inválido ou expirou. Peça um novo na tela de login.');

    await this.prisma.usuario.update({
      where: { id: u.id },
      data: { senhaHash: await argon2.hash(dados.novaSenha, ARGON2), trocarSenha: false, senhaAlteradaEm: new Date(), tentativasFalhas: 0, bloqueadoAte: null },
    });
    await this.sessoes.encerrarTodas(u.id);
    await this.eventos.registrar('RECUPERACAO_CONCLUIDA', ctx, { usuarioId: u.id, clienteId: u.clienteId });
  }
}
