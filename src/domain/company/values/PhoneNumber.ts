import { fail, ok, type ParseResult } from '../../shared/Result';

const RU_NATIONAL_LENGTH = 10;

/**
 * Телефон в формате E.164 (`+79161234567`).
 *
 * Выгрузка приходит в человеческом формате `+7 (916) 123-45-67`, но встречаются
 * `8 (925) abc-12-34` и просто `+7`. Хранить телефон в исходном виде нельзя:
 * по нему невозможно ни искать, ни сравнивать записи. Поэтому каноническая
 * форма — E.164, а сырое значение сохраняется рядом (`phone_raw`) для разбора.
 */
export class PhoneNumber {
  private constructor(readonly e164: string) {}

  static parse(raw: unknown): ParseResult<PhoneNumber | null> {
    if (raw === null || raw === undefined) {
      return ok(null);
    }

    if (typeof raw !== 'string') {
      return fail(`телефон имеет неожидаемый тип ${typeof raw}`);
    }

    const trimmed = raw.trim();

    if (trimmed === '') {
      return ok(null);
    }

    // Буквы в номере — признак заглушки или испорченной ячейки,
    // а не «лишнего символа», который можно молча выкинуть.
    if (/[a-zA-Zа-яА-Я]/.test(trimmed)) {
      return fail(`«${raw}» содержит буквы`);
    }

    const digits = trimmed.replace(/\D/g, '');

    if (digits.length === 0) {
      return fail(`«${raw}» не содержит цифр`);
    }

    const national = PhoneNumber.toRussianNational(digits);

    if (national === null) {
      return fail(`«${raw}» не похож на российский номер (${digits.length} цифр)`);
    }

    return ok(new PhoneNumber(`+7${national}`));
  }

  /**
   * Приводит запись к 10 национальным цифрам: `+7…`, `8…` и запись без кода
   * страны — это один и тот же номер, записанный тремя способами.
   */
  private static toRussianNational(digits: string): string | null {
    if (digits.length === RU_NATIONAL_LENGTH) {
      return digits;
    }

    if (
      digits.length === RU_NATIONAL_LENGTH + 1 &&
      (digits.startsWith('7') || digits.startsWith('8'))
    ) {
      return digits.slice(1);
    }

    return null;
  }

  /** Формат для показа пользователю: `+7 (916) 123-45-67`. */
  toDisplayString(): string {
    const national = this.e164.slice(2);

    return `+7 (${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6, 8)}-${national.slice(8, 10)}`;
  }

  toString(): string {
    return this.e164;
  }
}
