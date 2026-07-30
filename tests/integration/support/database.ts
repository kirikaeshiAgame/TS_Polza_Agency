import { resolve } from 'node:path';

import type { Pool } from 'pg';

import { Migrator } from '../../../src/infrastructure/db/Migrator';
import { getPool } from '../../../src/infrastructure/db/pool';
import { SilentLogger } from '../../../src/infrastructure/logging/ConsoleLogger';

/**
 * Пересоздаёт схему с нуля и применяет миграции.
 *
 * `DROP SCHEMA public CASCADE` вместо `TRUNCATE`: так проверяется и сам прогон
 * миграций тоже. Если миграция сломается, интеграционные тесты упадут сразу,
 * а не через месяц на чужой машине.
 */
export async function resetDatabase(): Promise<Pool> {
  const pool = getPool();

  await pool.query('DROP SCHEMA IF EXISTS public CASCADE');
  await pool.query('CREATE SCHEMA public');

  const migrator = new Migrator(
    pool,
    resolve(process.cwd(), 'db', 'migrations'),
    new SilentLogger(),
  );

  await migrator.migrate();

  return pool;
}

/** Одно скалярное значение — для проверок вида «сколько записей в таблице». */
export async function scalar<T>(pool: Pool, sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await pool.query<Record<string, T>>(sql, params);
  const row = rows[0];

  if (!row) {
    throw new Error(`Запрос не вернул строк: ${sql}`);
  }

  const [value] = Object.values(row);

  if (value === undefined) {
    throw new Error(`Запрос не вернул значения: ${sql}`);
  }

  return value;
}

export async function countRows(pool: Pool, table: string): Promise<number> {
  // Имя таблицы подставляется в текст запроса, но приходит только
  // из литералов в тестах, не из внешних данных.
  return scalar<number>(pool, `SELECT count(*)::bigint FROM ${table}`);
}
