import 'dotenv/config';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { json, raw, urlencoded } from 'express';
import { AFD_LIMITE } from './afd/afd.controller';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { config } from './seguranca/config';
import { CABECALHO_CSRF } from './seguranca/origem';

async function bootstrap() {
  const cfg = config(); // falha na inicialização se a configuração for insegura
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: cfg.NODE_ENV === 'production' ? ['error', 'warn', 'log'] : undefined,
  });

  // Atrás de balanceador/proxy: número de saltos confiáveis para obter o IP real do cliente.
  app.set('trust proxy', cfg.TRUST_PROXY);
  app.disable('x-powered-by');

  // Cabeçalhos de segurança. A API só devolve JSON, então a CSP é a mais restrita possível.
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      hsts: { maxAge: 31536000, includeSubDomains: true, preload: true },
      referrerPolicy: { policy: 'no-referrer' },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  app.use((_req: unknown, res: { setHeader(k: string, v: string): void }, next: () => void) => {
    res.setHeader('Cache-Control', 'no-store'); // respostas com dados pessoais não ficam em cache
    res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');
    next();
  });

  // Arquivo AFD: único caminho que aceita corpo binário maior. O resto da API fica limitado a 100 kB.
  app.use('/api/afd/importar', raw({ type: 'application/octet-stream', limit: AFD_LIMITE }));
  app.use(json({ limit: '100kb' }));
  app.use(urlencoded({ extended: false, limit: '100kb' }));
  app.use(cookieParser());

  app.setGlobalPrefix('api');
  app.enableCors({
    origin: cfg.CORS_ORIGIN.split(','),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization', CABECALHO_CSRF],
    maxAge: 600,
  });
  app.enableShutdownHooks();

  await app.listen(cfg.PORT);
  new Logger('Genck Ponto').log(`API ouvindo na porta ${cfg.PORT} (${cfg.NODE_ENV})`);
}

bootstrap().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
