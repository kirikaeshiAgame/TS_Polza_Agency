import type { DataSource, RawCompanyRow } from '../company/Company';

/**
 * Источник сырых строк о компаниях.
 *
 * Благодаря этому порту загрузка JSON-страниц и загрузка CSV — это один
 * и тот же use-case с разными адаптерами, а не два похожих скрипта.
 * Добавить третий формат (например, XLSX) = написать один класс.
 *
 * Строки отдаются потоком (AsyncIterable), а не массивом: выгрузка на миллион
 * записей не должна требовать миллион записей в памяти.
 */
export interface CompanySource {
  /** Имя источника для протокола загрузок. */
  readonly source: DataSource;
  /** Человекочитаемое описание для логов: путь к файлу или каталогу. */
  readonly description: string;

  rows(): AsyncIterable<RawCompanyRow>;
}
