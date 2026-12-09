import { defineConfig } from 'vitest/config';

// Testes de segurança ponta a ponta: sobem a API compilada contra um banco de teste.
export default defineConfig({
  test: {
    include: ['test/**/*.e2e.ts'],
    globalSetup: ['test/preparar.ts'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
