import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { config as loadEnvFile } from 'dotenv';

/**
 * Подтягивает .env для CLI-скриптов.
 *
 * Next.js читает .env сам, а скрипты, запускаемые через tsx, — нет.
 * Уже заданные переменные окружения не переопределяются: в CI конфигурация
 * приходит из секретов раннера, а не из файла, и она должна побеждать.
 */
export function loadDotEnv(fileName = '.env'): void {
  const path = resolve(process.cwd(), fileName);

  if (!existsSync(path)) {
    return;
  }

  loadEnvFile({ path, override: false, quiet: true });
}
