import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env['APP_BASE_URL'] ?? 'http://localhost:3000';

/**
 * e2e-тесты проверяют страницу целиком: браузер, серверный рендер, Postgres.
 *
 * Прогоняются на production-сборке (`build` + `start`), а не на dev-сервере:
 * в бой уезжает именно она, и проверять надо её. Побочный полезный эффект —
 * тесты не ловят перекомпиляцию на ходу и не мигают.
 */
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] === undefined ? 0 : 1,
  workers: 1,
  reporter: process.env['CI'] === undefined ? [['list']] : [['list'], ['html', { open: 'never' }]],
  timeout: 30_000,

  use: {
    baseURL,
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },

  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],

  webServer: {
    command: 'npm run build && npm run start',
    url: baseURL,
    reuseExistingServer: process.env['CI'] === undefined,
    timeout: 180_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
