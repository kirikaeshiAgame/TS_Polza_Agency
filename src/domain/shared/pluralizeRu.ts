/**
 * Русское склонение существительного при числительном.
 *
 * «1184 компаний» — это заметная небрежность в отчёте, который читают люди.
 * Правило выбора формы одинаковое для всех слов, поэтому решается один раз здесь,
 * а не подгоняется по месту.
 *
 * @param forms три формы: для 1, для 2–4, для 5–20 («компания», «компании», «компаний»)
 */
export function pluralizeRu(
  count: number,
  forms: readonly [one: string, few: string, many: string],
): string {
  const absolute = Math.abs(count) % 100;
  const lastDigit = absolute % 10;

  // 11–14 — исключение: «14 компаний», а не «14 компании».
  if (absolute > 10 && absolute < 20) {
    return forms[2];
  }

  if (lastDigit > 1 && lastDigit < 5) {
    return forms[1];
  }

  if (lastDigit === 1) {
    return forms[0];
  }

  return forms[2];
}

/** Число вместе с правильной формой слова: «1184 компании». */
export function withCount(
  count: number,
  forms: readonly [one: string, few: string, many: string],
): string {
  return `${count} ${pluralizeRu(count, forms)}`;
}

/** Часто используемые наборы форм. */
export const FORMS = {
  company: ['компания', 'компании', 'компаний'] as const,
  finding: ['находка', 'находки', 'находок'] as const,
  kind: ['класс', 'класса', 'классов'] as const,
  row: ['строка', 'строки', 'строк'] as const,
  review: ['отзыв', 'отзыва', 'отзывов'] as const,
} satisfies Record<string, readonly [string, string, string]>;
