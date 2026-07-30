import type { Vocabulary } from '../../domain/ports/CompanyRepository';
import { normalizedText } from '../../domain/shared/text';
import type { CompanySource } from '../../domain/ports/CompanySource';

/** Сколько раз значение должно встретиться, чтобы попасть в справочник. */
const MIN_OCCURRENCES = 2;

/**
 * Построение справочника городов и категорий из самого источника.
 *
 * Зачем: чтобы понять, что «Санкат-Петербург» — опечатка, а «Владивосток» —
 * просто новый город, нужен список настоящих названий. Зашивать его
 * в константы нельзя: справочник живёт в данных, а не в коде.
 *
 * Порог в два вхождения отсекает как раз опечатки: настоящий город в выгрузке
 * на тысячу компаний встречается десятки раз, а «Санкат-Петербург» — один.
 * Поэтому справочник строится по «чистой» JSON-выгрузке и уже к нему
 * приводится CSV.
 */
export class VocabularyBuilder {
  async fromSource(source: CompanySource): Promise<Vocabulary> {
    const cities = new Map<string, number>();
    const categories = new Map<string, number>();

    for await (const row of source.rows()) {
      bump(cities, row.values['city']);
      bump(categories, row.values['category']);
    }

    return {
      cities: frequentValues(cities),
      categories: frequentValues(categories),
    };
  }

  /** Объединяет справочники: то, что уже в базе, плюс то, что нашлось в источнике. */
  merge(first: Vocabulary, second: Vocabulary): Vocabulary {
    return {
      cities: unique([...first.cities, ...second.cities]),
      categories: unique([...first.categories, ...second.categories]),
    };
  }
}

function bump(counters: Map<string, number>, value: unknown): void {
  // Только строки: если в поле города приехало число или объект,
  // в справочник ему точно не надо.
  if (typeof value !== 'string') {
    return;
  }

  const normalized = normalizedText(value);

  if (normalized === null) {
    return;
  }

  counters.set(normalized, (counters.get(normalized) ?? 0) + 1);
}

function frequentValues(counters: Map<string, number>): readonly string[] {
  return [...counters.entries()]
    .filter(([, count]) => count >= MIN_OCCURRENCES)
    .map(([value]) => value)
    .sort((a, b) => a.localeCompare(b, 'ru'));
}

function unique(values: readonly string[]): readonly string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b, 'ru'));
}
