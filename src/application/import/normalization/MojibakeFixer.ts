/** Байты 0x80–0xBF — «хвост» второго байта UTF-8-последовательности. */
const CONTINUATION_BYTE_START = 0x80;
const CONTINUATION_BYTE_END = 0xbf;

/**
 * Таблица cp1251 в обе стороны, построенная штатным декодером Node.
 *
 * Вручную такую таблицу набивать нельзя: 0x98 в cp1251 не определён,
 * а несколько позиций легко спутать с визуально похожими латинскими буквами.
 * Декодер знает раскладку точно, поэтому просто спрашиваем его про все 256 байт.
 */
const { byteByChar, continuationChars } = (() => {
  const decoder = new TextDecoder('windows-1251');
  const byChar = new Map<string, number>();
  const continuation: string[] = [];

  for (let byte = 0; byte <= 0xff; byte += 1) {
    const char = decoder.decode(new Uint8Array([byte]));

    // U+FFFD означает, что байт в кодировке не определён (0x98).
    if (char === '�') {
      continue;
    }

    byChar.set(char, byte);

    if (byte >= CONTINUATION_BYTE_START && byte <= CONTINUATION_BYTE_END) {
      continuation.push(char);
    }
  }

  return { byteByChar: byChar, continuationChars: continuation };
})();

/**
 * Первые байты UTF-8-последовательностей, которыми кодируется кириллица
 * (0xD0, 0xD1) и типографские кавычки (0xC2 для «…»). В cp1251 это `Р`, `С`, `В` —
 * отсюда узнаваемая подпись порчи `РћРћРћ В«` вместо `ООО «`.
 */
const LEAD_CHARS = ['Р', 'С', 'В'];

/**
 * Признак порчи: ведущий символ, за которым идёт символ из «хвостового»
 * диапазона cp1251. В осмысленном русском тексте такой пары не встречается.
 */
const CORRUPTION_SIGNATURE = new RegExp(
  `[${escapeForCharClass(LEAD_CHARS.join(''))}][${escapeForCharClass(continuationChars.join(''))}]`,
  'u',
);

function escapeForCharClass(value: string): string {
  return value.replace(/[\\\]^-]/g, '\\$&');
}

/**
 * Починка текста, испорченного перекодировкой (mojibake).
 *
 * Как получается порча: файл записан в UTF-8, а прочитан как cp1251.
 * Каждая русская буква (два байта в UTF-8) превращается в два символа
 * cp1251-таблицы: `ООО «Заря Тех»` → `РћРћРћ В«Р—Р°СЂСЏ РўРµС…В»`.
 *
 * Починка — обратная операция: собрать из символов байты по таблице cp1251
 * и прочитать их как UTF-8. Применяется только если результат похож
 * на осмысленный русский текст: слепо перекодировать всё нельзя, иначе
 * пострадают нормальные названия.
 */
export class MojibakeFixer {
  /** Доля кириллицы, ниже которой результат перекодировки считается мусором. */
  private static readonly MIN_CYRILLIC_RATIO = 0.5;

  looksCorrupted(value: string): boolean {
    return CORRUPTION_SIGNATURE.test(value);
  }

  /**
   * Возвращает исправленную строку либо `null`, если строка не испорчена
   * или починка не дала осмысленного результата.
   */
  fix(value: string): string | null {
    if (!this.looksCorrupted(value)) {
      return null;
    }

    const decoded = this.decodeAsUtf8(value);

    if (decoded === null || decoded === value) {
      return null;
    }

    // Проверяем, что стало лучше, а не просто иначе.
    if (decoded.includes('�') || this.cyrillicRatio(decoded) < MojibakeFixer.MIN_CYRILLIC_RATIO) {
      return null;
    }

    return decoded;
  }

  private decodeAsUtf8(value: string): string | null {
    const bytes = new Uint8Array(value.length);

    for (let index = 0; index < value.length; index += 1) {
      const byte = byteByChar.get(value[index] ?? '');

      // Символа нет в cp1251 — значит, строка испорчена не так, как мы думаем.
      if (byte === undefined) {
        return null;
      }

      bytes[index] = byte;
    }

    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return null;
    }
  }

  private cyrillicRatio(value: string): number {
    const letters = value.replace(/[^\p{L}]/gu, '');

    if (letters.length === 0) {
      return 0;
    }

    const cyrillic = letters.match(/\p{Script=Cyrillic}/gu)?.length ?? 0;

    return cyrillic / letters.length;
  }
}
