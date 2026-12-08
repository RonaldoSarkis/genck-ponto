import { Injectable, Logger } from '@nestjs/common';
import { createTransport, Transporter } from 'nodemailer';
import { config } from './config';

/**
 * Envio de e-mail por SMTP (ex.: Amazon SES em sa-east-1). Só o necessário sai do sistema:
 * o e-mail do destinatário e o texto da mensagem. Sem imagens externas nem rastreamento.
 */
@Injectable()
export class EmailService {
  private readonly log = new Logger('Email');
  private transporte: Transporter | null = null;

  get ligado() {
    return !!config().SMTP_HOST;
  }

  private obterTransporte() {
    const c = config();
    this.transporte ??= createTransport({
      host: c.SMTP_HOST,
      port: c.SMTP_PORT,
      secure: c.SMTP_TLS === 'tls',
      requireTLS: c.SMTP_TLS === 'starttls',
      ignoreTLS: c.SMTP_TLS === 'nenhum',
      auth: c.SMTP_USER ? { user: c.SMTP_USER, pass: c.SMTP_PASS } : undefined,
      tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
      connectionTimeout: 10_000,
      socketTimeout: 15_000,
    });
    return this.transporte;
  }

  async enviar(para: string, assunto: string, texto: string, html: string) {
    try {
      await this.obterTransporte().sendMail({ from: config().SMTP_FROM, to: para, subject: assunto, text: texto, html });
    } catch (e) {
      // Não registra o endereço nem o conteúdo (o link tem um token).
      const { code, responseCode } = (e ?? {}) as { code?: string; responseCode?: number };
      this.log.error(`Falha ao enviar e-mail (código ${code ?? '-'}, resposta SMTP ${responseCode ?? '-'})`);
    }
  }
}
