import type { Pool } from 'pg';

import type { AnomalyKind, AnomalySeverity } from '../../domain/anomaly/Anomaly';
import type { DataSource } from '../../domain/company/Company';

export interface AnomalyGroup {
  readonly kind: AnomalyKind;
  readonly severity: AnomalySeverity;
  readonly total: number;
  readonly examples: readonly AnomalyExample[];
}

export interface AnomalyExample {
  readonly lineRef: string;
  readonly sourceId: string | null;
  readonly field: string | null;
  readonly rawValue: string | null;
  readonly resolvedValue: string | null;
  readonly note: string | null;
}

export interface ImportRunSummary {
  readonly id: number;
  readonly source: DataSource;
  readonly status: string;
  readonly startedAt: Date;
  readonly finishedAt: Date | null;
  readonly rowsRead: number;
  readonly rowsInserted: number;
  readonly rowsUpdated: number;
  readonly rowsDeduplicated: number;
  readonly rowsRejected: number;
  readonly anomaliesDetected: number;
}

export interface RejectedRowSummary {
  readonly lineRef: string;
  readonly reasons: readonly string[];
  readonly raw: Record<string, unknown>;
}

export interface FieldCompleteness {
  readonly field: string;
  readonly filled: number;
  readonly total: number;
}

export interface SoftDuplicateLink {
  readonly aliasSourceId: string;
  readonly canonicalSourceId: string;
  readonly companyName: string;
  readonly city: string | null;
  readonly address: string | null;
}

/** Сколько примеров показывать на каждый класс аномалий в отчёте. */
const EXAMPLES_PER_KIND = 5;

/**
 * Идентификаторы последних прогонов — по одному на источник.
 *
 * Таблицы `data_anomalies` и `rejected_rows` накапливают историю: это полезно,
 * чтобы сравнивать прогоны между собой. Но отчёт должен описывать текущее
 * состояние базы, а не сумму всех загрузок за всё время — иначе после второго
 * запуска в ANOMALIES.md окажется удвоенное число находок.
 */
const LATEST_RUNS_CTE = `
  latest_runs AS (
      SELECT DISTINCT ON (source) id
        FROM import_runs
       WHERE status = 'succeeded'
       ORDER BY source, started_at DESC
  )
`;

/**
 * Чтение сводок для ANOMALIES.md и REPORT.md.
 *
 * Отчёты не пишутся руками — они выводятся из того, что реально попало в базу
 * при загрузке. Так они не расходятся с данными: перезалили выгрузку, пересобрали
 * отчёт, цифры сошлись. Руками остаётся только интерпретация.
 */
export class PgReportRepository {
  constructor(private readonly pool: Pool) {}

  /** Аномалии, сгруппированные по классу, с примерами для каждого. */
  async anomalyGroups(): Promise<readonly AnomalyGroup[]> {
    const { rows } = await this.pool.query<{
      kind: AnomalyKind;
      severity: AnomalySeverity;
      total: number;
      examples: AnomalyExample[];
    }>(
      `WITH ${LATEST_RUNS_CTE},
       ranked AS (
           SELECT kind,
                  severity,
                  line_ref,
                  source_id,
                  field,
                  raw_value,
                  resolved_value,
                  note,
                  row_number() OVER (PARTITION BY kind ORDER BY id) AS position,
                  count(*)     OVER (PARTITION BY kind)             AS total
             FROM data_anomalies
            WHERE import_run_id IN (SELECT id FROM latest_runs)
       )
       SELECT kind,
              min(severity)  AS severity,
              max(total)     AS total,
              jsonb_agg(
                  jsonb_build_object(
                      'lineRef',       line_ref,
                      'sourceId',      source_id,
                      'field',         field,
                      'rawValue',      raw_value,
                      'resolvedValue', resolved_value,
                      'note',          note
                  ) ORDER BY position
              ) FILTER (WHERE position <= $1) AS examples
         FROM ranked
        GROUP BY kind
        ORDER BY max(total) DESC, kind`,
      [EXAMPLES_PER_KIND],
    );

    return rows.map((row) => ({
      kind: row.kind,
      severity: row.severity,
      total: row.total,
      examples: row.examples,
    }));
  }

  /** Последний завершённый прогон по каждому источнику. */
  async latestImportRuns(): Promise<readonly ImportRunSummary[]> {
    const { rows } = await this.pool.query<{
      id: number;
      source: DataSource;
      status: string;
      started_at: Date;
      finished_at: Date | null;
      rows_read: number;
      rows_inserted: number;
      rows_updated: number;
      rows_deduplicated: number;
      rows_rejected: number;
      anomalies_detected: number;
    }>(
      `SELECT DISTINCT ON (source)
              id, source, status, started_at, finished_at,
              rows_read, rows_inserted, rows_updated,
              rows_deduplicated, rows_rejected, anomalies_detected
         FROM import_runs
        ORDER BY source, started_at DESC`,
    );

    return rows.map((row) => ({
      id: row.id,
      source: row.source,
      status: row.status,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      rowsRead: row.rows_read,
      rowsInserted: row.rows_inserted,
      rowsUpdated: row.rows_updated,
      rowsDeduplicated: row.rows_deduplicated,
      rowsRejected: row.rows_rejected,
      anomaliesDetected: row.anomalies_detected,
    }));
  }

  async rejectedRows(): Promise<readonly RejectedRowSummary[]> {
    const { rows } = await this.pool.query<{
      line_ref: string;
      reasons: string[];
      raw: Record<string, unknown>;
    }>(
      `WITH ${LATEST_RUNS_CTE}
       SELECT line_ref, reasons, raw
         FROM rejected_rows
        WHERE import_run_id IN (SELECT id FROM latest_runs)
        ORDER BY id`,
    );

    return rows.map((row) => ({ lineRef: row.line_ref, reasons: row.reasons, raw: row.raw }));
  }

  /** Связи «новый идентификатор → уже загруженная компания». */
  async softDuplicateLinks(): Promise<readonly SoftDuplicateLink[]> {
    const { rows } = await this.pool.query<{
      alias_source_id: string;
      canonical_source_id: string;
      name: string;
      city: string | null;
      address: string | null;
    }>(
      `SELECT a.source_id AS alias_source_id,
              c.source_id AS canonical_source_id,
              c.name,
              ci.name     AS city,
              c.address
         FROM company_source_aliases AS a
         JOIN companies AS c  ON c.id = a.company_id
         LEFT JOIN cities AS ci ON ci.id = c.city_id
        ORDER BY a.source_id`,
    );

    return rows.map((row) => ({
      aliasSourceId: row.alias_source_id,
      canonicalSourceId: row.canonical_source_id,
      companyName: row.name,
      city: row.city,
      address: row.address,
    }));
  }

  /**
   * Заполненность полей по базе целиком.
   *
   * Именно эта таблица отвечает на вопрос «какого качества база»: сколько
   * компаний реально можно достать по телефону или найти по сайту.
   */
  async fieldCompleteness(): Promise<readonly FieldCompleteness[]> {
    const { rows } = await this.pool.query<{
      total: number;
      with_city: number;
      with_category: number;
      with_address: number;
      with_rating: number;
      with_reviews: number;
      with_valid_site: number;
      with_valid_phone: number;
      with_any_contact: number;
    }>(
      `SELECT count(*)                                              AS total,
              count(city_id)                                        AS with_city,
              count(category_id)                                    AS with_category,
              count(address)                                        AS with_address,
              count(rating)                                         AS with_rating,
              count(*) FILTER (WHERE reviews_count > 0)             AS with_reviews,
              count(*) FILTER (WHERE website_is_valid)              AS with_valid_site,
              count(*) FILTER (WHERE phone_is_valid)                AS with_valid_phone,
              count(*) FILTER (WHERE phone_is_valid OR website_is_valid) AS with_any_contact
         FROM companies`,
    );

    const row = rows[0];

    if (!row) {
      return [];
    }

    const total = row.total;

    return [
      { field: 'город', filled: row.with_city, total },
      { field: 'категория', filled: row.with_category, total },
      { field: 'адрес', filled: row.with_address, total },
      { field: 'рейтинг', filled: row.with_rating, total },
      { field: 'есть отзывы', filled: row.with_reviews, total },
      { field: 'валидный сайт', filled: row.with_valid_site, total },
      { field: 'валидный телефон', filled: row.with_valid_phone, total },
      { field: 'хотя бы один канал связи', filled: row.with_any_contact, total },
    ];
  }

  /** Разбивка компаний по источнику, из которого они пришли впервые. */
  async companiesBySource(): Promise<ReadonlyMap<string, number>> {
    const { rows } = await this.pool.query<{ source: string; count: number }>(
      `SELECT source, count(*)::bigint AS count FROM companies GROUP BY source ORDER BY source`,
    );

    return new Map(rows.map((row) => [row.source, row.count]));
  }

  /** Телефоны, не прошедшие валидацию, но сохранённые для ручного разбора. */
  async invalidPhoneSamples(limit = 10): Promise<readonly { sourceId: string; raw: string }[]> {
    const { rows } = await this.pool.query<{ source_id: string; phone_raw: string }>(
      `SELECT source_id, phone_raw
         FROM companies
        WHERE phone_raw IS NOT NULL
        ORDER BY source_id
        LIMIT $1`,
      [limit],
    );

    return rows.map((row) => ({ sourceId: row.source_id, raw: row.phone_raw }));
  }
}
