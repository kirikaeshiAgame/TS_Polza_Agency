/**
 * Явные соответствия, которые нельзя вывести из расстояния между строками:
 * иноязычное написание и общепринятые сокращения.
 */
const EXPLICIT_ALIASES: ReadonlyMap<string, string> = new Map([
  ['moscow', 'Москва'],
  ['moskva', 'Москва'],
  ['msk', 'Москва'],
  ['мск', 'Москва'],
  ['saint petersburg', 'Санкт-Петербург'],
  ['st petersburg', 'Санкт-Петербург'],
  ['saint-petersburg', 'Санкт-Петербург'],
  ['spb', 'Санкт-Петербург'],
  ['спб', 'Санкт-Петербург'],
  ['питер', 'Санкт-Петербург'],
  ['санкт петербург', 'Санкт-Петербург'],
  ['ekaterinburg', 'Екатеринбург'],
  ['nizhny novgorod', 'Нижний Новгород'],
  ['n novgorod', 'Нижний Новгород'],
  ['нижний новгород', 'Нижний Новгород'],
  ['ростов на дону', 'Ростов-на-Дону'],
]);

/** Максимальное расстояние правки, при котором опечатка считается той же строкой. */
const MAX_EDIT_DISTANCE = 2;

/** Ниже этой длины исправлять опечатки нельзя: «Уфа» и «Ufa» — разные вещи. */
const MIN_LENGTH_FOR_FUZZY_MATCH = 5;

export type CityMatchKind = 'exact' | 'alias' | 'fuzzy' | 'unknown';

export interface CityMatch {
  readonly kind: CityMatchKind;
  /** Каноническое название либо исходное значение, если сопоставить не удалось. */
  readonly city: string;
  /** Расстояние правки — заполняется только для kind === 'fuzzy'. */
  readonly distance?: number;
}

/**
 * Приведение названия города к справочному.
 *
 * Справочник берётся из «чистой» части выгрузки (JSON-страницы): там 20 городов
 * без вариантов написания. CSV же приносит `Moscow`, `москва`, `Москва `
 * с хвостовым пробелом и `Санкат-Петербург` с опечаткой. Без канонизации
 * в справочнике окажется пять разных «Москв», и любая группировка по городу
 * начнёт врать.
 *
 * Три уровня сопоставления, от надёжного к рискованному:
 *   1) точное совпадение без учёта регистра;
 *   2) словарь явных псевдонимов;
 *   3) расстояние Дамерау — Левенштейна ≤ 2 для строк от 5 символов.
 * Если ни один не сработал — значение остаётся как есть и помечается как
 * неизвестный город: выдумывать город за поставщика данных мы не вправе.
 */
export class CityCanonicalizer {
  private readonly byLowerName: ReadonlyMap<string, string>;

  constructor(private readonly knownCities: readonly string[]) {
    this.byLowerName = new Map(knownCities.map((city) => [city.toLowerCase(), city]));
  }

  match(rawCity: string): CityMatch {
    const trimmed = rawCity.trim().replace(/\s+/g, ' ');

    if (trimmed === '') {
      return { kind: 'unknown', city: '' };
    }

    const lower = trimmed.toLowerCase();

    const exact = this.byLowerName.get(lower);
    if (exact !== undefined) {
      // Регистр или лишние пробелы — тоже отличие от справочника,
      // но починка тут безрисковая, поэтому это не «fuzzy».
      return { kind: exact === rawCity ? 'exact' : 'alias', city: exact };
    }

    const alias = EXPLICIT_ALIASES.get(lower);
    if (alias !== undefined) {
      return { kind: 'alias', city: alias };
    }

    const fuzzy = this.findClosest(lower);
    if (fuzzy !== null) {
      return { kind: 'fuzzy', city: fuzzy.city, distance: fuzzy.distance };
    }

    return { kind: 'unknown', city: trimmed };
  }

  private findClosest(lower: string): { city: string; distance: number } | null {
    if (lower.length < MIN_LENGTH_FOR_FUZZY_MATCH) {
      return null;
    }

    let best: { city: string; distance: number } | null = null;

    for (const candidate of this.knownCities) {
      const distance = damerauLevenshtein(lower, candidate.toLowerCase(), MAX_EDIT_DISTANCE);

      if (distance <= MAX_EDIT_DISTANCE && (best === null || distance < best.distance)) {
        best = { city: candidate, distance };
      }
    }

    return best;
  }
}

/**
 * Расстояние Дамерау — Левенштейна с ранним выходом.
 *
 * Транспозиция учитывается отдельно от вставки и удаления, потому что
 * перестановка соседних букв — самая частая опечатка при ручном вводе,
 * и по обычному Левенштейну она стоила бы две правки вместо одной.
 * Если минимум в строке уже больше лимита, дальше считать бессмысленно.
 */
export function damerauLevenshtein(a: string, b: string, limit = Number.POSITIVE_INFINITY): number {
  if (a === b) {
    return 0;
  }

  if (Math.abs(a.length - b.length) > limit) {
    return limit + 1;
  }

  // Держим только три строки матрицы: полная матрица тут не нужна.
  let previousPrevious: number[] = [];
  let previous: number[] = Array.from({ length: b.length + 1 }, (_, index) => index);
  let current: number[] = [];

  for (let i = 1; i <= a.length; i += 1) {
    current = new Array<number>(b.length + 1);
    current[0] = i;
    let rowMinimum = current[0];

    for (let j = 1; j <= b.length; j += 1) {
      const substitutionCost = a[i - 1] === b[j - 1] ? 0 : 1;

      let value = Math.min(
        (current[j - 1] ?? 0) + 1,
        (previous[j] ?? 0) + 1,
        (previous[j - 1] ?? 0) + substitutionCost,
      );

      const isTransposition = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1];

      if (isTransposition) {
        value = Math.min(value, (previousPrevious[j - 2] ?? 0) + 1);
      }

      current[j] = value;
      rowMinimum = Math.min(rowMinimum, value);
    }

    if (rowMinimum > limit) {
      return limit + 1;
    }

    previousPrevious = previous;
    previous = current;
  }

  return previous[b.length] ?? limit + 1;
}
