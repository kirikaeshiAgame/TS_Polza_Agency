import { describe, expect, it } from 'vitest';

import { DedupKey } from '@/domain/company/DedupKey';

describe('DedupKey', () => {
  /**
   * Главный сценарий: в review.csv шесть компаний приехали под новыми
   * идентификаторами c_900006…c_900011 с ободранным написанием названия.
   * Ключ обязан совпасть с уже загруженной записью, иначе база удвоится.
   */
  describe('склеивает записи, различающиеся только оформлением названия', () => {
    const softDuplicates: readonly (readonly [string, string, string, string])[] = [
      ['АО Флагман Лаб', 'АО «Флагман Лаб»', 'Пермь', 'ул. Южная, д. 113'],
      ['АО Сокол', 'АО «Сокол»', 'Пермь', 'ул. Советская, д. 81'],
      ['Модуль Строй', '«Модуль Строй»', 'Ростов-на-Дону', 'ул. Набережная, д. 36'],
      ['АО Сокол Лаб', 'АО «Сокол Лаб»', 'Воронеж', 'ул. Северная, д. 30'],
      ['Прайм Плюс', '«Прайм Плюс»', 'Пермь', 'ул. Пушкина, д. 86'],
      ['АО Орион Групп', 'АО «Орион Групп»', 'Москва', 'ул. Центральная, д. 44'],
    ];

    it.each(softDuplicates)('«%s» ≡ «%s»', (bare, quoted, city, address) => {
      const fromCsv = DedupKey.build({ name: bare, city, address });
      const fromJson = DedupKey.build({ name: quoted, city, address });

      expect(fromCsv.value).toBe(fromJson.value);
    });
  });

  it('игнорирует организационно-правовую форму', () => {
    const withForm = DedupKey.build({
      name: 'ООО «Заря Тех»',
      city: 'Москва',
      address: 'ул. Мира, д. 1',
    });
    const withoutForm = DedupKey.build({
      name: '«Заря Тех»',
      city: 'Москва',
      address: 'ул. Мира, д. 1',
    });

    expect(withForm.value).toBe(withoutForm.value);
  });

  it('игнорирует регистр и «ё»', () => {
    const a = DedupKey.build({ name: 'АО «Полёт Лаб»', city: 'Пермь', address: 'ул. Мира, д. 2' });
    const b = DedupKey.build({ name: 'ао "полет лаб"', city: 'пермь', address: 'ул. Мира, д. 2' });

    expect(a.value).toBe(b.value);
  });

  it('игнорирует номер офиса: в разных выгрузках он то есть, то нет', () => {
    const withOffice = DedupKey.build({
      name: 'ООО «Кварц Тех»',
      city: 'Москва',
      address: 'ул. Садовая, д. 60, офис 376',
    });
    const withoutOffice = DedupKey.build({
      name: 'ООО «Кварц Тех»',
      city: 'Москва',
      address: 'ул. Садовая, д. 60',
    });

    expect(withOffice.value).toBe(withoutOffice.value);
  });

  describe('не склеивает разные компании', () => {
    it('разные номера домов', () => {
      const a = DedupKey.build({
        name: 'ООО «Ритм»',
        city: 'Воронеж',
        address: 'ул. Северная, д. 81',
      });
      const b = DedupKey.build({
        name: 'ООО «Ритм»',
        city: 'Воронеж',
        address: 'ул. Северная, д. 82',
      });

      expect(a.value).not.toBe(b.value);
    });

    it('разные города при одинаковом адресе', () => {
      const a = DedupKey.build({ name: 'ООО «Ритм»', city: 'Москва', address: 'ул. Мира, д. 1' });
      const b = DedupKey.build({ name: 'ООО «Ритм»', city: 'Казань', address: 'ул. Мира, д. 1' });

      expect(a.value).not.toBe(b.value);
    });

    it('однокоренные, но разные названия', () => {
      // В выгрузке рядом живут «Восток», «Восток Групп», «Восток Тех» —
      // это разные компании, и склеивать их нельзя.
      const keys = ['«Восток»', 'ООО «Восток Групп»', 'ООО «Восток Тех»'].map(
        (name) => DedupKey.build({ name, city: 'Уфа', address: 'ул. Мира, д. 72' }).value,
      );

      expect(new Set(keys).size).toBe(3);
    });

    it('разные улицы с тем же номером дома', () => {
      const a = DedupKey.build({ name: 'ООО «Ритм»', city: 'Москва', address: 'ул. Ленина, д. 5' });
      const b = DedupKey.build({
        name: 'ООО «Ритм»',
        city: 'Москва',
        address: 'ул. Пушкина, д. 5',
      });

      expect(a.value).not.toBe(b.value);
    });
  });

  it('устойчив к отсутствующим городу и адресу', () => {
    const key = DedupKey.build({ name: 'ООО «Без адреса»', city: null, address: null });

    expect(key.value).toBe('без адреса||');
  });

  it('нормализует неразрывные пробелы и двойные пробелы', () => {
    const a = DedupKey.build({
      name: 'ООО  «Заря Тех»',
      city: 'Москва',
      address: 'ул. Мира, д. 1',
    });
    const b = DedupKey.build({ name: 'ООО «Заря Тех»', city: 'Москва', address: 'ул. Мира, д. 1' });

    expect(a.value).toBe(b.value);
  });
});
