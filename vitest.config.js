// vitest.config.js
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Inject describe/it/expect as globals so legacy CJS test files work
    // without needing explicit `import { describe } from 'vitest'`
    globals: true,
    include: ['src/**/*.{test,spec}.{js,ts}'],
    // Padrões de teste: um clone limpo (sem .env) precisa rodar a suíte. Valores reais do ambiente têm precedência.
    env: {
      NODE_ENV: process.env.NODE_ENV || 'test',
      TOKEN_SECRET: process.env.TOKEN_SECRET || 'segredo-somente-para-testes-0123456789',
    },
  },
});
