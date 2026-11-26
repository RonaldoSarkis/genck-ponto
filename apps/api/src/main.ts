import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api');
  app.enableCors({ origin: process.env.CORS_ORIGIN?.split(',') ?? true, credentials: true });
  const porta = Number(process.env.PORT ?? 3000);
  await app.listen(porta);
  console.log(`Genck Ponto API ouvindo na porta ${porta}`);
}
bootstrap();
