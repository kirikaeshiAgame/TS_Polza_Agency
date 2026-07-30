import type { Pool } from 'pg';

import type { Anomaly } from '../../domain/anomaly/Anomaly';
import type { CompanyView, DataSource, NormalizedCompany } from '../../domain/company/Company';
import type {
  CompanyListQuery,
  CompanyListResult,
  CompanyRepository,
  ImportRunTotals,
  PersistOutcome,
  RejectedRow,
  Vocabulary,
} from '../../domain/ports/CompanyRepository';

interface CompanyRow {
  id: number;
  source_id: string;
  name: string;
  city: string | null;
  category: string | null;
  address: string | null;
  rating: number | null;
  reviews_count: number;
  website: string | null;
  phone_e164: string | null;
}

/**
 * Реализация хранилища компаний на PostgreSQL.
 *
 * Единственное место в проекте, где есть SQL. Все запросы параметризованы:
 * значения уходят через `$1, $2, …`, конкатенации пользовательского ввода
 * в текст запроса нет ни в одном месте, включая поиск по названию.
 *
 * Справочники городов и категорий кэшируются в памяти на время прогона:
 * при загрузке тысячи компаний из двадцати городов ходить в базу за id города
 * тысячу раз бессмысленно.
 */
export class PgCompanyRepository implements CompanyRepository {
  private readonly cityIds = new Map<string, number>();
  private readonly categoryIds = new Map<string, number>();

  constructor(private readonly pool: Pool) {}

  async startImportRun(source: DataSource): Promise<number> {
    const { rows } = await this.pool.query<{ id: number }>(
      `INSERT INTO import_runs (source) VALUES ($1) RETURNING id`,
      [source],
    );

    const row = rows[0];

    if (!row) {
      throw new Error('Не удалось создать запись о запуске загрузки');
    }

    return row.id;
  }

  async finishImportRun(
    runId: number,
    totals: ImportRunTotals,
    status: 'succeeded' | 'failed',
  ): Promise<void> {
    await this.pool.query(
      `UPDATE import_runs
          SET finished_at        = now(),
              status             = $2,
              rows_read          = $3,
              rows_inserted      = $4,
              rows_updated       = $5,
              rows_deduplicated  = $6,
              rows_rejected      = $7,
              anomalies_detected = $8
        WHERE id = $1`,
      [
        runId,
        status,
        totals.rowsRead,
        totals.rowsInserted,
        totals.rowsUpdated,
        totals.rowsDeduplicated,
        totals.rowsRejected,
        totals.anomaliesDetected,
      ],
    );
  }

  /**
   * Идемпотентное сохранение компании.
   *
   * Три ветки, в порядке проверки:
   *   1) идентификатор уже помечен как псевдоним существующей компании —
   *      значит, эту строку мы разбирали в предыдущий прогон, повторять нечего;
   *   2) естественный ключ занят другой компанией — это дубль под новым
   *      идентификатором: новую запись не создаём, а запоминаем связь;
   *   3) обычный upsert по `source_id`.
   *
   * Порядок существенный: без проверки (2) шестёрка `c_900006…c_900011`
   * из review.csv удвоила бы соответствующие компании в базе, а уникальный
   * индекс по `dedup_key` уронил бы загрузку.
   */
  async save(company: NormalizedCompany): Promise<PersistOutcome> {
    const alias = await this.findAlias(company.sourceId);

    if (alias !== null) {
      return {
        kind: 'linked-as-duplicate',
        companyId: alias.companyId,
        existingSourceId: alias.canonicalSourceId,
      };
    }

    const owner = await this.findByDedupKey(company.dedupKey);

    if (owner !== null && owner.sourceId !== company.sourceId) {
      await this.linkAlias(company.sourceId, owner.id, owner.sourceId);

      return {
        kind: 'linked-as-duplicate',
        companyId: owner.id,
        existingSourceId: owner.sourceId,
      };
    }

    return this.upsert(company);
  }

  private async upsert(company: NormalizedCompany): Promise<PersistOutcome> {
    const cityId = company.city === null ? null : await this.resolveCityId(company.city);
    const categoryId =
      company.category === null ? null : await this.resolveCategoryId(company.category);

    // `xmax = 0` — приём, позволяющий отличить вставку от обновления
    // в одном запросе: у только что вставленной строки системный столбец
    // xmax равен нулю, у обновлённой — нет.
    const { rows } = await this.pool.query<{ id: number; inserted: boolean }>(
      `INSERT INTO companies (
           source_id, dedup_key, name, city_id, category_id, address,
           rating, reviews_count, website, website_is_valid,
           phone_e164, phone_raw, phone_is_valid, source
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       ON CONFLICT (source_id) DO UPDATE
          SET dedup_key        = EXCLUDED.dedup_key,
              name             = EXCLUDED.name,
              city_id          = EXCLUDED.city_id,
              category_id      = EXCLUDED.category_id,
              address          = EXCLUDED.address,
              rating           = EXCLUDED.rating,
              reviews_count    = EXCLUDED.reviews_count,
              website          = EXCLUDED.website,
              website_is_valid = EXCLUDED.website_is_valid,
              phone_e164       = EXCLUDED.phone_e164,
              phone_raw        = EXCLUDED.phone_raw,
              phone_is_valid   = EXCLUDED.phone_is_valid
       RETURNING id, (xmax = 0) AS inserted`,
      [
        company.sourceId,
        company.dedupKey,
        company.name,
        cityId,
        categoryId,
        company.address,
        company.rating,
        company.reviewsCount,
        company.website,
        company.websiteIsValid,
        company.phoneE164,
        company.phoneRaw,
        company.phoneIsValid,
        company.source,
      ],
    );

    const row = rows[0];

    if (!row) {
      throw new Error(`Не удалось сохранить компанию ${company.sourceId}`);
    }

    return row.inserted
      ? { kind: 'inserted', companyId: row.id }
      : { kind: 'updated', companyId: row.id };
  }

  private async findAlias(
    sourceId: string,
  ): Promise<{ companyId: number; canonicalSourceId: string } | null> {
    const { rows } = await this.pool.query<{ company_id: number; canonical_source_id: string }>(
      `SELECT a.company_id, c.source_id AS canonical_source_id
         FROM company_source_aliases AS a
         JOIN companies AS c ON c.id = a.company_id
        WHERE a.source_id = $1`,
      [sourceId],
    );

    const row = rows[0];

    return row ? { companyId: row.company_id, canonicalSourceId: row.canonical_source_id } : null;
  }

  private async findByDedupKey(dedupKey: string): Promise<{ id: number; sourceId: string } | null> {
    const { rows } = await this.pool.query<{ id: number; source_id: string }>(
      `SELECT id, source_id FROM companies WHERE dedup_key = $1`,
      [dedupKey],
    );

    const row = rows[0];

    return row ? { id: row.id, sourceId: row.source_id } : null;
  }

  private async linkAlias(sourceId: string, companyId: number, canonical: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO company_source_aliases (source_id, company_id, reason)
       VALUES ($1, $2, $3)
       ON CONFLICT (source_id) DO NOTHING`,
      [sourceId, companyId, `дубль компании ${canonical} по названию, городу и адресу`],
    );
  }

  async saveAnomalies(runId: number, anomalies: readonly Anomaly[]): Promise<void> {
    if (anomalies.length === 0) {
      return;
    }

    // Одна вставка на всю порцию: 1500 отдельных INSERT-ов на загрузку
    // вместо восьми — заметная разница по времени и по шуму в логах.
    await this.pool.query(
      `INSERT INTO data_anomalies
           (import_run_id, kind, severity, source_id, line_ref, field, raw_value, resolved_value, note)
       SELECT $1, kind, severity, source_id, line_ref, field, raw_value, resolved_value, note
         FROM jsonb_to_recordset($2::jsonb) AS payload(
                kind TEXT, severity TEXT, source_id TEXT, line_ref TEXT,
                field TEXT, raw_value TEXT, resolved_value TEXT, note TEXT
              )`,
      [
        runId,
        JSON.stringify(
          anomalies.map((anomaly) => ({
            kind: anomaly.kind,
            severity: anomaly.severity,
            source_id: anomaly.sourceId,
            line_ref: anomaly.lineRef,
            field: anomaly.field,
            raw_value: anomaly.rawValue,
            resolved_value: anomaly.resolvedValue,
            note: anomaly.note,
          })),
        ),
      ],
    );
  }

  async saveRejectedRows(runId: number, rows: readonly RejectedRow[]): Promise<void> {
    if (rows.length === 0) {
      return;
    }

    await this.pool.query(
      `INSERT INTO rejected_rows (import_run_id, line_ref, raw, reasons)
       SELECT $1, line_ref, raw, reasons
         FROM jsonb_to_recordset($2::jsonb) AS payload(
                line_ref TEXT, raw JSONB, reasons TEXT[]
              )`,
      [
        runId,
        JSON.stringify(
          rows.map((row) => ({ line_ref: row.lineRef, raw: row.raw, reasons: row.reasons })),
        ),
      ],
    );
  }

  /**
   * Постраничная выдача с поиском по названию и фильтром по городу.
   *
   * Поиск идёт по `ILIKE '%…%'`, опирающемуся на триграммный GIN-индекс —
   * иначе на каждый ввод в поле поиска был бы полный проход по таблице.
   * Общее число найденного берётся оконной функцией в том же запросе:
   * отдельный `SELECT count(*)` пришлось бы держать синхронным по условиям,
   * и рано или поздно фильтры разошлись бы.
   */
  async list(query: CompanyListQuery): Promise<CompanyListResult> {
    const search = query.search?.trim();
    const city = query.city?.trim();
    const offset = (query.page - 1) * query.pageSize;

    const { rows } = await this.pool.query<CompanyRow & { total: number }>(
      `SELECT c.id,
              c.source_id,
              c.name,
              ci.name  AS city,
              cat.name AS category,
              c.address,
              c.rating,
              c.reviews_count,
              c.website,
              c.phone_e164,
              count(*) OVER () AS total
         FROM companies AS c
         LEFT JOIN cities     AS ci  ON ci.id  = c.city_id
         LEFT JOIN categories AS cat ON cat.id = c.category_id
        WHERE ($1::text IS NULL OR c.name ILIKE '%' || $1 || '%')
          AND ($2::text IS NULL OR ci.name = $2)
        ORDER BY c.rating DESC NULLS LAST, c.reviews_count DESC, c.id ASC
        LIMIT $3 OFFSET $4`,
      [
        search === undefined || search === '' ? null : search,
        city === undefined || city === '' ? null : city,
        query.pageSize,
        offset,
      ],
    );

    return {
      items: rows.map(toCompanyView),
      total: rows[0]?.total ?? 0,
    };
  }

  async listCities(): Promise<readonly string[]> {
    const { rows } = await this.pool.query<{ name: string }>(
      `SELECT ci.name
         FROM cities AS ci
         JOIN companies AS c ON c.city_id = ci.id
        GROUP BY ci.name
        ORDER BY ci.name`,
    );

    return rows.map((row) => row.name);
  }

  async countCompanies(): Promise<number> {
    const { rows } = await this.pool.query<{ count: number }>(
      `SELECT count(*)::bigint AS count FROM companies`,
    );

    return rows[0]?.count ?? 0;
  }

  async readVocabulary(): Promise<Vocabulary> {
    const [cities, categories] = await Promise.all([
      this.pool.query<{ name: string }>(`SELECT name FROM cities ORDER BY name`),
      this.pool.query<{ name: string }>(`SELECT name FROM categories ORDER BY name`),
    ]);

    return {
      cities: cities.rows.map((row) => row.name),
      categories: categories.rows.map((row) => row.name),
    };
  }

  private async resolveCityId(city: string): Promise<number> {
    return this.resolveDictionaryId('cities', city, this.cityIds);
  }

  private async resolveCategoryId(category: string): Promise<number> {
    return this.resolveDictionaryId('categories', category, this.categoryIds);
  }

  /**
   * Идентификатор справочного значения, при необходимости создавая его.
   *
   * Имя таблицы подставляется в текст запроса, но не приходит извне: вызвать
   * метод можно только двумя приватными обёртками выше с литеральными именами.
   */
  private async resolveDictionaryId(
    table: 'cities' | 'categories',
    name: string,
    cache: Map<string, number>,
  ): Promise<number> {
    const cached = cache.get(name);

    if (cached !== undefined) {
      return cached;
    }

    const { rows } = await this.pool.query<{ id: number }>(
      `INSERT INTO ${table} (name) VALUES ($1)
       ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [name],
    );

    const row = rows[0];

    if (!row) {
      throw new Error(`Не удалось получить идентификатор справочного значения «${name}»`);
    }

    cache.set(name, row.id);

    return row.id;
  }
}

function toCompanyView(row: CompanyRow): CompanyView {
  return {
    id: row.id,
    sourceId: row.source_id,
    name: row.name,
    city: row.city,
    category: row.category,
    address: row.address,
    rating: row.rating,
    reviewsCount: row.reviews_count,
    website: row.website,
    phone: row.phone_e164,
  };
}
