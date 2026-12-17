import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // os testes de rules compartilham o mesmo emulador: rodar em sequência
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
