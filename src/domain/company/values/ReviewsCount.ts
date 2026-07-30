import { fail, ok, type ParseResult } from '../../shared/Result';

import { isAbsenceMarker } from './absence';

/**
 * Число отзывов: целое неотрицательное.
 *
 * В выгрузке попадаются `-10`, `"45.5"` и `"много"`. Все три случая означают
 * «настоящее значение неизвестно», но различать их важно — причина попадает
 * в журнал аномалий, чтобы поставщику данных было что предъявить.
 */
export class ReviewsCount {
  private constructor(readonly value: number) {}

  static zero(): ReviewsCount {
    return new ReviewsCount(0);
  }

  static parse(raw: unknown): ParseResult<ReviewsCount | null> {
    if (raw === null || raw === undefined) {
      return ok(null);
    }

    if (typeof raw === 'number') {
      return ReviewsCount.fromNumber(raw, String(raw));
    }

    if (typeof raw !== 'string') {
      return fail(`число отзывов имеет неожидаемый тип ${typeof raw}`);
    }

    const trimmed = raw.trim();

    if (trimmed === '' || isAbsenceMarker(trimmed)) {
      return ok(null);
    }

    // Пробелы-разделители разрядов («1 250») — тоже след ручной правки таблицы.
    const normalized = trimmed.replace(/[\s\u00A0]/g, '').replace(',', '.');
    const parsed = Number(normalized);

    if (!Number.isFinite(parsed)) {
      return fail(`«${raw}» не является числом`);
    }

    return ReviewsCount.fromNumber(parsed, raw);
  }

  private static fromNumber(value: number, raw: string): ParseResult<ReviewsCount | null> {
    if (!Number.isInteger(value)) {
      // Дробное число отзывов не «почти правильное», а бессмысленное:
      // округление скрыло бы поломку в источнике.
      return fail(`число отзывов ${raw} дробное`);
    }

    if (value < 0) {
      return fail(`число отзывов ${raw} отрицательное`);
    }

    return ok(new ReviewsCount(value));
  }

  toString(): string {
    return String(this.value);
  }
}
