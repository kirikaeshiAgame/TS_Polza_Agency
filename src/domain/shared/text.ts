/**
 * Приведение значения неизвестного типа к строке.
 *
 * Обычный `String(value)` на объекте даёт `[object Object]` — то есть молча
 * теряет содержимое. Для загрузчика это недопустимо: если в поле выгрузки
 * вместо строки приехал вложенный объект, мы должны увидеть его в журнале
 * аномалий целиком, а не безликую заглушку.
 */
export function stringifyUnknown(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }

  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }

  try {
    // JSON.stringify возвращает undefined для функций и symbol,
    // но такие значения в выгрузках не встречаются, а типы этого не знают.
    return JSON.stringify(value);
  } catch {
    // Циклическая ссылка: сохранить содержимое не получится,
    // но и молчать нельзя — вернём явную отметку.
    return '[значение невозможно представить строкой]';
  }
}

/**
 * Неразрывный пробел (U+00A0) — в выгрузках попадается вместо обычного.
 * Записан escape-последовательностью намеренно: невидимый символ
 * в исходном коде прочитать невозможно.
 */
const NON_BREAKING_SPACE = /\u00A0/g;

/**
 * Нормализованный текст либо `null`, если значение пустое.
 *
 * Схлопывает пробельные последовательности и убирает неразрывные пробелы:
 * без этого «Москва » и «Москва» окажутся в справочнике двумя городами.
 */
export function normalizedText(value: unknown): string | null {
  const trimmed = stringifyUnknown(value)
    .replace(NON_BREAKING_SPACE, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return trimmed === '' ? null : trimmed;
}
