import { createReadStream } from 'node:fs';
import { basename } from 'node:path';

import { parse } from 'csv-parse';

import { COMPANY_FIELDS } from '../../application/import/normalization/ColumnShiftRepair';
import type { DataSource, RawCompanyRow } from '../../domain/company/Company';
import type { CompanySource } from '../../domain/ports/CompanySource';
import type { Logger } from '../../domain/ports/Logger';

/**
 * Источник компаний из CSV-файла.
 *
 * Парсер взят готовый (`csv-parse`): экранирование кавычек, переводы строк
 * внутри значений и CRLF — решённая задача, и своя реализация здесь была бы
 * источником тонких ошибок, а не признаком мастерства.
 *
 * Три настройки заданы осознанно:
 *   • `relax_column_count` — строка с лишней или недостающей колонкой не должна
 *     ронять загрузку целиком: такая строка есть в файле, и её надо разобрать
 *     и зафиксировать, а не потерять вместе с остальными 200;
 *   • `bom` — выгрузки из Excel часто приходят с маркером порядка байтов
 *     (U+FEFF), и без этой настройки он приклеился бы к имени первой колонки:
 *     вместо `id` получилось бы невидимо отличающееся имя, и сверка колонок
 *     со схемой сразу дала бы ложную тревогу;
 *   • `trim: false` — обрезка пробелов скрыла бы аномалию «Москва » с хвостовым
 *     пробелом, а её надо увидеть и записать в отчёт.
 */
export class CsvFileSource implements CompanySource {
  readonly source: DataSource = 'review_csv';

  constructor(
    private readonly filePath: string,
    private readonly logger: Logger,
  ) {}

  get description(): string {
    return `CSV-файл ${this.filePath}`;
  }

  async *rows(): AsyncIterable<RawCompanyRow> {
    const fileName = basename(this.filePath);

    const parser = createReadStream(this.filePath, { encoding: 'utf8' }).pipe(
      parse({
        columns: true,
        bom: true,
        trim: false,
        skip_empty_lines: true,
        relax_column_count: true,
        relax_quotes: true,
        info: true,
      }),
    );

    let headerChecked = false;

    for await (const entry of parser) {
      const { record, info } = entry as {
        record: Record<string, unknown>;
        info: { lines: number };
      };

      if (!headerChecked) {
        this.checkHeader(record, fileName);
        headerChecked = true;
      }

      yield { lineRef: `${fileName}:${info.lines}`, values: record };
    }
  }

  /**
   * Набор колонок сверяется с ожидаемым один раз.
   *
   * Это не формальность: файл называется `review.csv` и по названию должен
   * содержать отзывы, а по факту в нём та же схема компаний. Расхождение имени
   * и содержимого лучше увидеть в логе загрузки, чем через полчаса в данных.
   */
  private checkHeader(record: Record<string, unknown>, fileName: string): void {
    const actual = Object.keys(record);
    const expected = new Set<string>(COMPANY_FIELDS);

    const unexpected = actual.filter((column) => !expected.has(column));
    const missing = [...expected].filter((column) => !actual.includes(column));

    if (unexpected.length > 0) {
      this.logger.warn(`${fileName}: неожидаемые колонки — ${unexpected.join(', ')}`);
    }

    if (missing.length > 0) {
      this.logger.warn(`${fileName}: отсутствуют колонки — ${missing.join(', ')}`);
    }

    if (unexpected.length === 0 && missing.length === 0) {
      this.logger.info(
        `${fileName}: набор колонок совпадает со схемой компаний (${actual.length} колонок)`,
      );
    }
  }
}
