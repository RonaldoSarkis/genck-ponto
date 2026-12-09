import { ChildProcess, execFileSync, execSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';

export const PORTA = 3100;
let servidor: ChildProcess | undefined;
// Cada execução usa um banco novo e descartável, criado aqui e removido no final.
const NOME_BANCO = `genck_ponto_teste_${Date.now()}`;
const URL_ADMIN = process.env.DATABASE_URL_ADMIN ?? 'postgresql://genck:genck@localhost:5432/postgres';
if (!/^postgres(ql)?:\/\/[^\s"'`;|&$]+$/.test(URL_ADMIN)) throw new Error('DATABASE_URL_ADMIN inválida');
const URL_TESTE = URL_ADMIN.replace(/\/[^/?]+(\?|$)/, `/${NOME_BANCO}$1`);

export async function setup() {
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    PORT: String(PORTA),
    DATABASE_URL: URL_TESTE,
    JWT_SECRET: randomBytes(48).toString('base64'),
    DATA_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    CORS_ORIGIN: 'http://localhost:5173',
    MFA_OBRIGATORIO_GESTORES: 'true',
    LIMITE_LOGIN_POR_MINUTO: '1000',
    LIMITE_RECUPERACAO_POR_MINUTO: '1000',
    SEED_SENHA: 'Senha-De-Teste-123!',
    // Servidor SMTP de mentira, aberto pelo teste de recuperação de senha
    APP_URL: 'http://localhost:5173',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: '2525',
    SMTP_TLS: 'nenhum',
  };
  // Argumentos passados direto ao psql, sem shell: nada da variável de ambiente vira comando.
  execFileSync('psql', [URL_ADMIN, '-c', `CREATE DATABASE ${NOME_BANCO}`], { stdio: 'ignore' });
  process.env.URL_BANCO_TESTE = URL_TESTE;
  execSync('npx prisma migrate deploy', { env, stdio: 'ignore' });
  execSync('npx tsx prisma/seed.ts', { env, stdio: 'ignore' });
  execSync('npx tsx test/segundo-cliente.ts', { env, stdio: 'ignore' });
  servidor = spawn('node', ['dist/main.js'], { env, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 60; i++) {
    try {
      await fetch(`http://localhost:${PORTA}/api/auth/me`);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  throw new Error('API de teste não subiu');
}

export async function teardown() {
  servidor?.kill();
  await new Promise((r) => setTimeout(r, 500));
  if (!process.env.MANTER_BANCO_TESTE) execFileSync('psql', [URL_ADMIN, '-c', `DROP DATABASE IF EXISTS ${NOME_BANCO} WITH (FORCE)`], { stdio: 'ignore' });
}
