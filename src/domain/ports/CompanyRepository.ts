import type { Anomaly } from '../anomaly/Anomaly';
import type { CompanyView, DataSource, NormalizedCompany } from '../company/Company';

/** Что произошло с записью при сохранении. */
export type PersistOutcome =
  | { readonly kind: 'inserted'; readonly companyId: number }
  | { readonly kind: 'updated'; readonly companyId: number }
  /** Компания уже есть под другим source_id — запись не создана. */
  | {
      readonly kind: 'linked-as-duplicate';
      readonly companyId: number;
      readonly existingSourceId: string;
    };

export interface RejectedRow {
  readonly lineRef: string;
  readonly raw: Readonly<Record<string, unknown>>;
  readonly reasons: readonly string[];
}

export interface ImportRunTotals {
  readonly rowsRead: number;
  readonly rowsInserted: number;
  readonly rowsUpdated: number;
  readonly rowsDeduplicated: number;
  readonly rowsRejected: number;
  readonly anomaliesDetected: number;
}

/** Параметры выдачи компаний в интерфейсе. */
export interface CompanyListQuery {
  /** Поиск по названию, подстрока без учёта регистра. */
  readonly search?: string | undefined;
  readonly city?: string | undefined;
  readonly page: number;
  readonly pageSize: number;
}

export interface CompanyListResult {
  readonly items: readonly CompanyView[];
  readonly total: number;
}

/** Справочные значения, уже известные базе. */
export interface Vocabulary {
  readonly cities: readonly string[];
  readonly categories: readonly string[];
}

/**
 * Порт доступа к хранилищу компаний.
 *
 * Use-case-и зависят от этого интерфейса, а не от pg: домен ничего не знает
 * ни про SQL, ни про имена таблиц. Это же позволяет тестировать логику
 * импорта на подставном хранилище, без поднятого Postgres.
 */
export interface CompanyRepository {
  /** Открывает запись о запуске загрузки, возвращает её идентификатор. */
  startImportRun(source: DataSource): Promise<number>;

  /** Закрывает запуск: фиксирует итоги и статус. */
  finishImportRun(
    runId: number,
    totals: ImportRunTotals,
    status: 'succeeded' | 'failed',
  ): Promise<void>;

  /** Идемпотентно сохраняет компанию: вставка, обновление или связывание с дублем. */
  save(company: NormalizedCompany): Promise<PersistOutcome>;

  saveAnomalies(runId: number, anomalies: readonly Anomaly[]): Promise<void>;

  saveRejectedRows(runId: number, rows: readonly RejectedRow[]): Promise<void>;

  list(query: CompanyListQuery): Promise<CompanyListResult>;

  /** Список городов для фильтра в интерфейсе. */
  listCities(): Promise<readonly string[]>;

  countCompanies(): Promise<number>;

  /**
   * Справочники, накопленные предыдущими загрузками.
   *
   * Нужны для канонизации: чтобы понять, что «Санкат-Петербург» — опечатка,
   * загрузчик CSV должен знать список настоящих городов, а он появляется
   * в базе после загрузки «чистых» JSON-страниц.
   */
  readVocabulary(): Promise<Vocabulary>;
}
