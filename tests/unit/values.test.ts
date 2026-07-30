import { describe, expect, it } from 'vitest';

import { PhoneNumber } from '@/domain/company/values/PhoneNumber';
import { Rating } from '@/domain/company/values/Rating';
import { ReviewsCount } from '@/domain/company/values/ReviewsCount';
import { Website } from '@/domain/company/values/Website';

describe('Rating', () => {
  it('принимает число из JSON-выгрузки', () => {
    const parsed = Rating.parse(4.1);

    expect(parsed.ok).toBe(true);
    expect(parsed.ok && parsed.value?.value).toBe(4.1);
  });

  it('принимает десятичную запятую — след выгрузки через Excel', () => {
    // Строка «4,5» встречается в review.csv у c_001010.
    const parsed = Rating.parse('4,5');

    expect(parsed.ok).toBe(true);
    expect(parsed.ok && parsed.value?.value).toBe(4.5);
  });

  it.each(['', null, undefined, 'N/A', 'нет данных', '—'])(
    'считает %s отсутствием оценки, а не ошибкой',
    (raw) => {
      const parsed = Rating.parse(raw);

      expect(parsed.ok).toBe(true);
      expect(parsed.ok && parsed.value).toBeNull();
    },
  );

  it.each([
    [-3, 'вне диапазона'],
    [7.2, 'вне диапазона'],
  ])('отклоняет %s (%s)', (raw) => {
    const parsed = Rating.parse(raw);

    expect(parsed.ok).toBe(false);
    expect(!parsed.ok && parsed.reason).toContain('вне диапазона');
  });

  it('отклоняет нечисловой текст', () => {
    const parsed = Rating.parse('отлично');

    expect(parsed.ok).toBe(false);
  });

  it('округляет до одного знака — так же, как NUMERIC(2,1) в схеме', () => {
    const parsed = Rating.parse(4.26);

    expect(parsed.ok && parsed.value?.value).toBe(4.3);
  });
});

describe('ReviewsCount', () => {
  it('принимает целое', () => {
    const parsed = ReviewsCount.parse(191);

    expect(parsed.ok && parsed.value?.value).toBe(191);
  });

  it('принимает ноль', () => {
    const parsed = ReviewsCount.parse('0');

    expect(parsed.ok && parsed.value?.value).toBe(0);
  });

  it('отклоняет дробное значение вместо округления', () => {
    // «45.5» из c_001079: округление скрыло бы поломку источника.
    const parsed = ReviewsCount.parse('45.5');

    expect(parsed.ok).toBe(false);
    expect(!parsed.ok && parsed.reason).toContain('дробное');
  });

  it('отклоняет отрицательное значение', () => {
    const parsed = ReviewsCount.parse('-10');

    expect(parsed.ok).toBe(false);
    expect(!parsed.ok && parsed.reason).toContain('отрицательное');
  });

  it('отклоняет текст «много»', () => {
    const parsed = ReviewsCount.parse('много');

    expect(parsed.ok).toBe(false);
  });

  it('терпит пробелы-разделители разрядов', () => {
    const parsed = ReviewsCount.parse('1 250');

    expect(parsed.ok && parsed.value?.value).toBe(1250);
  });
});

describe('PhoneNumber', () => {
  it('приводит человеческий формат к E.164', () => {
    const parsed = PhoneNumber.parse('+7 (495) 248-44-40');

    expect(parsed.ok && parsed.value?.e164).toBe('+74952484440');
  });

  it.each([
    ['8 (925) 450-53-99', '+79254505399'],
    ['79161234567', '+79161234567'],
    ['9161234567', '+79161234567'],
  ])('%s → %s', (raw, expected) => {
    const parsed = PhoneNumber.parse(raw);

    expect(parsed.ok && parsed.value?.e164).toBe(expected);
  });

  it('отклоняет номер с буквами', () => {
    // «8 (925) abc-12-34» из c_001004.
    const parsed = PhoneNumber.parse('8 (925) abc-12-34');

    expect(parsed.ok).toBe(false);
    expect(!parsed.ok && parsed.reason).toContain('буквы');
  });

  it('отклоняет обрубок «+7»', () => {
    const parsed = PhoneNumber.parse('+7');

    expect(parsed.ok).toBe(false);
  });

  it('считает пустую строку отсутствием телефона', () => {
    const parsed = PhoneNumber.parse('');

    expect(parsed.ok).toBe(true);
    expect(parsed.ok && parsed.value).toBeNull();
  });

  it('возвращает читаемый формат для интерфейса', () => {
    const parsed = PhoneNumber.parse('+79161234567');

    expect(parsed.ok && parsed.value?.toDisplayString()).toBe('+7 (916) 123-45-67');
  });
});

describe('Website', () => {
  it('принимает нормальный адрес', () => {
    const parsed = Website.parse('https://sfera-group-229.ru');

    expect(parsed.ok && parsed.value.website?.url).toBe('https://sfera-group-229.ru');
    expect(parsed.ok && parsed.value.website?.host).toBe('sfera-group-229.ru');
  });

  it('исправляет опечатку в схеме и сообщает об этом', () => {
    // «htp://sintez-service-453.ru» из c_001020.
    const parsed = Website.parse('htp://sintez-service-453.ru');

    expect(parsed.ok && parsed.value.website?.url).toBe('http://sintez-service-453.ru');
    expect(parsed.ok && parsed.value.repairedFrom).toBe('htp://sintez-service-453.ru');
  });

  it('отклоняет схему без домена', () => {
    // «https://» из c_001132 формально непусто, но сайтом не является.
    const parsed = Website.parse('https://');

    expect(parsed.ok).toBe(false);
  });

  it.each(['нет сайта', '', 'отсутствует', '—'])('считает %s отсутствием сайта', (raw) => {
    const parsed = Website.parse(raw);

    expect(parsed.ok).toBe(true);
    expect(parsed.ok && parsed.value.website).toBeNull();
  });

  it('отклоняет адрес без точки в домене', () => {
    const parsed = Website.parse('http://localhost');

    expect(parsed.ok).toBe(false);
  });

  it('отклоняет ftp', () => {
    const parsed = Website.parse('ftp://files.example.ru');

    expect(parsed.ok).toBe(false);
  });
});
