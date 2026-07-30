import { Pool, types } from 'pg';

import { getEnv } from '../config/env';

/**
 * NUMERIC приезжает из драйвера строкой, чтобы не терять точность на деньгах.
 * Для рейтинга «3.9» точность double избыточна, а строка в типах мешает,
 * поэтому разбираем NUMERIC (OID 1700) в number явно и осознанно.
 */
types.setTypeParser(1700, (value) => Number.parseFloat(value));

/** BIGINT (OID 20): счётчики в наших запросах заведомо влезают в number. */
types.setTypeParser(20, (value) => Number.parseInt(value, 10));

let pool: Pool | undefined;

/**
 * Пул соединений — один на процесс.
 *
 * В dev-режиме Next.js перезагружает модули при каждом изменении файла,
 * поэтому пул кладётся в globalThis: иначе за сессию разработки накопятся
 * десятки повисших пулов и Postgres начнёт отказывать по max_connections.
 */
const globalForPool = globalThis as typeof globalThis & { __polzaPgPool?: Pool };

export function getPool(): Pool {
  if (globalForPool.__polzaPgPool) {
    return globalForPool.__polzaPgPool;
  }

  if (pool) {
    return pool;
  }

  const env = getEnv();

  pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: env.DATABASE_POOL_MAX,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    application_name: 'polza-companies',
  });

  pool.on('error', (error) => {
    // Ошибка простаивающего клиента не должна ронять процесс молча.
    console.error('[pg] ошибка простаивающего соединения:', error.message);
  });

  if (env.NODE_ENV !== 'production') {
    globalForPool.__polzaPgPool = pool;
  }

  return pool;
}

/** Закрывает пул. Нужно в CLI-скриптах и в teardown тестов. */
export async function closePool(): Promise<void> {
  const active = globalForPool.__polzaPgPool ?? pool;

  if (!active) {
    return;
  }

  await active.end();
  pool = undefined;
  delete globalForPool.__polzaPgPool;
}
