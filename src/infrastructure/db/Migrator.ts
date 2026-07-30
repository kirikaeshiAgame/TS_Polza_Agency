import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Pool } from 'pg';

import type { Logger } from '../../domain/ports/Logger';

const MIGRATIONS_TABLE = 'schema_migrations';

export interface AppliedMigration {
  readonly name: string;
  readonly appliedAt: Date;
}

/**
 * Минимальный прогонщик миграций: один .sql-файл — одна миграция,
 * порядок задаётся именем файла, применённые фиксируются в schema_migrations.
 *
 * Полноценный инструмент вроде node-pg-migrate здесь избыточен: миграции
 * простые, а прозрачность важнее — видно ровно тот SQL, который уходит в базу.
 * Каждая миграция выполняется в транзакции, поэтому упавший файл не оставляет
 * схему в половинчатом состоянии.
 */
export class Migrator {
  constructor(
    private readonly pool: Pool,
    private readonly migrationsDir: string,
    private readonly logger: Logger,
  ) {}

  async migrate(): Promise<AppliedMigration[]> {
    await this.ensureMigrationsTable();

    const available = await this.readMigrationFiles();
    const applied = await this.readAppliedNames();
    const pending = available.filter((file) => !applied.has(file));

    if (pending.length === 0) {
      this.logger.info('Миграции: изменений нет, схема актуальна');
      return [];
    }

    const result: AppliedMigration[] = [];

    for (const name of pending) {
      const sql = await readFile(join(this.migrationsDir, name), 'utf8');
      const appliedAt = await this.applyOne(name, sql);

      this.logger.info(`Миграция применена: ${name}`);
      result.push({ name, appliedAt });
    }

    return result;
  }

  private async applyOne(name: string, sql: string): Promise<Date> {
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');
      await client.query(sql);

      const inserted = await client.query<{ applied_at: Date }>(
        `INSERT INTO ${MIGRATIONS_TABLE} (name) VALUES ($1) RETURNING applied_at`,
        [name],
      );

      await client.query('COMMIT');

      const row = inserted.rows[0];

      if (!row) {
        throw new Error(`Не удалось зафиксировать миграцию ${name}`);
      }

      return row.applied_at;
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(
        `Миграция ${name} не применена: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    } finally {
      client.release();
    }
  }

  private async ensureMigrationsTable(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS ${MIGRATIONS_TABLE} (
        name       TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
  }

  private async readMigrationFiles(): Promise<string[]> {
    const entries = await readdir(this.migrationsDir);

    return entries.filter((name) => name.endsWith('.sql')).sort((a, b) => a.localeCompare(b, 'en'));
  }

  private async readAppliedNames(): Promise<Set<string>> {
    const { rows } = await this.pool.query<{ name: string }>(
      `SELECT name FROM ${MIGRATIONS_TABLE}`,
    );

    return new Set(rows.map((row) => row.name));
  }
}
