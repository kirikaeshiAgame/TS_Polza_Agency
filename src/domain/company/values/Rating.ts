import { fail, ok, type ParseResult } from '../../shared/Result';

import { isAbsenceMarker } from './absence';

const MIN_RATING = 0;
const MAX_RATING = 5;

/**
 * Рейтинг компании: число от 0 до 5 с одним знаком после запятой.
 *
 * В выгрузке встречается всё: `4.1`, `"4,5"` (русская локаль Excel), `"N/A"`,
 * пустая строка, `-3` и `7.2`. Класс — единственное место, которое знает,
 * что из этого допустимо, поэтому невалидный рейтинг физически не может
 * оказаться в базе.
 */
export class Rating {
  private constructor(readonly value: number) {}

  static parse(raw: unknown): ParseResult<Rating | null> {
    if (raw === null || raw === undefined) {
      return ok(null);
    }

    if (typeof raw === 'number') {
      return Rating.fromNumber(raw, String(raw));
    }

    if (typeof raw !== 'string') {
      return fail(`рейтинг имеет неожидаемый тип ${typeof raw}`);
    }

    const trimmed = raw.trim();

    if (trimmed === '') {
      return ok(null);
    }

    // «N/A», «нет данных», «—» — это способ записать отсутствие оценки,
    // а не ошибка разбора: возвращаем null. Сам факт нестандартного маркера
    // фиксирует вызывающий код — см. CompanyNormalizer.
    if (isAbsenceMarker(trimmed)) {
      return ok(null);
    }

    // Десятичная запятая — самый частый след выгрузки через Excel.
    const normalized = trimmed.replace(',', '.');
    const parsed = Number(normalized);

    if (!Number.isFinite(parsed)) {
      return fail(`«${raw}» не является числом`);
    }

    return Rating.fromNumber(parsed, raw);
  }

  private static fromNumber(value: number, raw: string): ParseResult<Rating | null> {
    if (value < MIN_RATING || value > MAX_RATING) {
      return fail(`рейтинг ${raw} вне диапазона ${MIN_RATING}–${MAX_RATING}`);
    }

    // NUMERIC(2,1) в схеме — округляем здесь, чтобы код и база сходились.
    return ok(new Rating(Math.round(value * 10) / 10));
  }

  toString(): string {
    return this.value.toFixed(1);
  }
}
