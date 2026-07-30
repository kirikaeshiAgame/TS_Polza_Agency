/** Источник, из которого запись попала в базу. */
export type DataSource = 'json_pages' | 'review_csv';

/** Сырая строка из любого источника: значения ещё не разобраны. */
export interface RawCompanyRow {
  /** Откуда взялась строка: «review.csv:37», «page_003.json[12]». */
  readonly lineRef: string;
  readonly values: Readonly<Record<string, unknown>>;
}

/**
 * Компания, прошедшая нормализацию и готовая к записи.
 *
 * Поля разделены на «есть значение» и `null` — промежуточного состояния
 * «строка с мусором» здесь уже не существует: весь мусор либо починен,
 * либо превращён в `null` и зафиксирован в журнале аномалий.
 */
export interface NormalizedCompany {
  readonly sourceId: string;
  readonly dedupKey: string;
  readonly name: string;
  readonly city: string | null;
  readonly category: string | null;
  readonly address: string | null;
  readonly rating: number | null;
  readonly reviewsCount: number;
  readonly website: string | null;
  readonly websiteIsValid: boolean;
  readonly phoneE164: string | null;
  readonly phoneRaw: string | null;
  readonly phoneIsValid: boolean;
  readonly source: DataSource;
}

/** Компания, прочитанная из базы для показа в интерфейсе. */
export interface CompanyView {
  readonly id: number;
  readonly sourceId: string;
  readonly name: string;
  readonly city: string | null;
  readonly category: string | null;
  readonly address: string | null;
  readonly rating: number | null;
  readonly reviewsCount: number;
  readonly website: string | null;
  readonly phone: string | null;
}
