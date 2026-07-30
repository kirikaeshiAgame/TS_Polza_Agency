import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

const srcRoot = fileURLToPath(new URL('./src', import.meta.url));

export default defineConfig({
  resolve: {
    alias: { '@': srcRoot },
  },
  test: {
    // Два независимых набора: unit гоняются всегда и мгновенно,
    // integration требуют поднятого Postgres — их запускают отдельной командой,
    // чтобы падение базы не выглядело как падение логики.
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['tests/unit/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
          environment: 'node',
          // Тесты делят одну базу: параллельные файлы затирали бы данные
          // друг друга, поэтому все они идут в одном процессе по очереди.
          pool: 'forks',
          poolOptions: { forks: { singleFork: true } },
          testTimeout: 120_000,
          hookTimeout: 120_000,
          setupFiles: ['tests/integration/setup.ts'],
        },
      },
    ],
  },
});
