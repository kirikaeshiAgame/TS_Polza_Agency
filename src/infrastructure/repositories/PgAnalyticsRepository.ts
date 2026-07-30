import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import type { Pool } from 'pg';

/** Имена запросов из db/queries.sql — они же требования задания. */
export const ANALYTICS_QUERIES = {
  topCategories: 'top_categories_by_company_count',
  avgRatingByCity: 'avg_rating_by_city',
  websiteShareByCategory: 'website_share_by_category',
} as const;

export type AnalyticsQueryName = (typeof ANALYTICS_QUERIES)[keyof typeof ANALYTICS_QUERIES];

export interface NamedQuery {
  readonly name: string;
  /** Строки комментария перед запросом — используются как описание. */
  readonly description: string;
  readonly sql: string;
}

export interface QueryOutcome {
  readonly query: NamedQuery;
  readonly rows: readonly Record<string, unknown>[];
  readonly durationMs: number;
}

const QUERY_MARKER = /^--\s*name:\s*(\S+)\s*$/;

/**
 * Аналитические запросы из `db/queries.sql`.
 *
 * SQL живёт в файле, а не в строках TypeScript, по двум причинам: задание
 * требует `queries.sql` как отдельный артефакт, и запросы должны быть
 * запускаемы напрямую через psql без участия приложения. Дублировать их
 * в коде значило бы получить две версии, которые рано или поздно разойдутся.
 */
export class PgAnalyticsRepository {
  private cachedQueries: readonly NamedQuery[] | undefined;

  constructor(
    private readonly pool: Pool,
    private readonly queriesFile = resolve(process.cwd(), 'db', 'queries.sql'),
  ) {}

  async readQueries(): Promise<readonly NamedQuery[]> {
    this.cachedQueries ??= parseNamedQueries(await readFile(this.queriesFile, 'utf8'));

    return this.cachedQueries;
  }

  /** Выполняет все запросы из файла по порядку. */
  async runAll(): Promise<readonly QueryOutcome[]> {
    const queries = await this.readQueries();
    const outcomes: QueryOutcome[] = [];

    for (const query of queries) {
      outcomes.push(await this.run(query));
    }

    return outcomes;
  }

  async runByName(name: AnalyticsQueryName): Promise<QueryOutcome> {
    const queries = await this.readQueries();
    const query = queries.find((candidate) => candidate.name === name);

    if (!query) {
      throw new Error(`Запрос «${name}» не найден в ${this.queriesFile}`);
    }

    return this.run(query);
  }

  private async run(query: NamedQuery): Promise<QueryOutcome> {
    const startedAt = Date.now();
    const { rows } = await this.pool.query<Record<string, unknown>>(query.sql);

    return { query, rows, durationMs: Date.now() - startedAt };
  }
}

/**
 * Разбирает файл на именованные запросы по маркерам `-- name: …`.
 *
 * Комментарии между маркером и первой строкой SQL становятся описанием
 * запроса: пояснение, зачем нужен фильтр по числу отзывов, полезно и в файле,
 * и в выводе отчёта, поэтому писать его дважды не нужно.
 */
export function parseNamedQueries(content: string): readonly NamedQuery[] {
  const queries: NamedQuery[] = [];

  let name: string | null = null;
  let descriptionLines: string[] = [];
  let sqlLines: string[] = [];

  const flush = (): void => {
    if (name === null) {
      return;
    }

    const sql = sqlLines.join('\n').trim();

    if (sql !== '') {
      queries.push({
        name,
        description: descriptionLines.join(' ').trim(),
        sql,
      });
    }

    name = null;
    descriptionLines = [];
    sqlLines = [];
  };

  for (const line of content.split(/\r?\n/)) {
    const marker = QUERY_MARKER.exec(line);

    if (marker?.[1] !== undefined) {
      flush();
      name = marker[1];
      continue;
    }

    if (name === null) {
      continue;
    }

    const comment = /^--\s?(.*)$/.exec(line);

    // Комментарии до начала SQL — описание; после — часть запроса,
    // и они уходят в базу вместе с ним.
    if (comment?.[1] !== undefined && sqlLines.length === 0) {
      descriptionLines.push(comment[1].trim());
      continue;
    }

    sqlLines.push(line);
  }

  flush();

  return queries;
}
