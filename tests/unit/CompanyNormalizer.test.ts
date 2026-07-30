import { beforeEach, describe, expect, it } from 'vitest';

import { AnomalyCollector } from '@/application/import/AnomalyCollector';
import { CompanyNormalizer } from '@/application/import/normalization/CompanyNormalizer';
import { AnomalyKind } from '@/domain/anomaly/Anomaly';
import type { RawCompanyRow } from '@/domain/company/Company';

import { KNOWN_CATEGORIES, KNOWN_CITIES } from '../fixtures/vocabulary';

function row(values: Record<string, unknown>, lineRef = 'review.csv:2'): RawCompanyRow {
  return { lineRef, values };
}

describe('CompanyNormalizer', () => {
  let normalizer: CompanyNormalizer;
  let anomalies: AnomalyCollector;

  beforeEach(() => {
    normalizer = new CompanyNormalizer({
      knownCities: [...KNOWN_CITIES],
      knownCategories: [...KNOWN_CATEGORIES],
      source: 'review_csv',
    });
    anomalies = new AnomalyCollector();
  });

  const kinds = (): AnomalyKind[] => [...anomalies.countByKind.keys()];

  it('пропускает чистую строку без единой претензии', () => {
    const outcome = normalizer.normalize(
      row({
        id: 'c_001005',
        name: 'ИП Богданов С. Д.',
        category: 'Ресторан',
        city: 'Санкт-Петербург',
        address: 'ул. Садовая, д. 112',
        rating: '3.8',
        reviews_count: '35',
        site: 'https://ip-815.ru',
        phone: '+7 (961) 193-15-11',
      }),
      anomalies,
    );

    expect(outcome.ok).toBe(true);
    expect(anomalies.totalCount).toBe(0);

    if (!outcome.ok) {
      return;
    }

    expect(outcome.company).toMatchObject({
      sourceId: 'c_001005',
      name: 'ИП Богданов С. Д.',
      city: 'Санкт-Петербург',
      category: 'Ресторан',
      rating: 3.8,
      reviewsCount: 35,
      website: 'https://ip-815.ru',
      websiteIsValid: true,
      phoneE164: '+79611931511',
      phoneIsValid: true,
      source: 'review_csv',
    });
  });

  it('лечит кодировку до сопоставления города со справочником', () => {
    // Строка c_001128: испорчены и название, и город.
    const outcome = normalizer.normalize(
      row({
        id: 'c_001128',
        name: 'РћРћРћ В«РўРµРјРї РњРµРґРёР°В»',
        category: 'Логистика',
        city: 'РЎР°РЅРєС‚-РџРµС‚РµСЂР±СѓСЂРі',
        address: 'ул. Мира, д. 1',
        rating: '4.0',
        reviews_count: '10',
        site: '',
        phone: '',
      }),
      anomalies,
    );

    expect(outcome.ok).toBe(true);

    if (!outcome.ok) {
      return;
    }

    expect(outcome.company.name).toBe('ООО «Темп Медиа»');
    // Ключевая проверка: город доехал до справочника уже читаемым,
    // поэтому распознан как точное совпадение, а не как неизвестный.
    expect(outcome.company.city).toBe('Санкт-Петербург');
    expect(kinds()).toContain(AnomalyKind.Mojibake);
    expect(kinds()).not.toContain(AnomalyKind.UnknownCity);
  });

  it('восстанавливает строку со съехавшими колонками', () => {
    // Строка c_001015 из review.csv в исходном виде.
    const outcome = normalizer.normalize(
      row({
        id: 'c_001015',
        name: 'АО «Платформа»',
        category: 'Пермь',
        city: 'ул. Советская, д. 89, офис 43',
        address: '',
        rating: '4.2',
        reviews_count: '77',
        site: '',
        phone: '+7 (383) 920-78-13',
      }),
      anomalies,
    );

    expect(outcome.ok).toBe(true);

    if (!outcome.ok) {
      return;
    }

    expect(outcome.company.city).toBe('Пермь');
    expect(outcome.company.address).toBe('ул. Советская, д. 89, офис 43');
    // Исходную категорию восстановить нечем — она потеряна в выгрузке.
    expect(outcome.company.category).toBeNull();
    expect(outcome.company.rating).toBe(4.2);
    expect(outcome.company.reviewsCount).toBe(77);
    expect(kinds()).toContain(AnomalyKind.ColumnShift);
  });

  it('не портит нормальную строку ложным срабатыванием сдвига', () => {
    const outcome = normalizer.normalize(
      row({
        id: 'c_000001',
        name: 'ООО «Прайм Медиа»',
        category: 'Типография',
        city: 'Челябинск',
        address: 'ул. Южная, д. 96',
        rating: 4.1,
        reviews_count: 191,
        site: null,
        phone: '+7 (495) 248-44-40',
      }),
      anomalies,
    );

    expect(outcome.ok).toBe(true);
    expect(kinds()).not.toContain(AnomalyKind.ColumnShift);
  });

  describe('обесценивает битые значения, но сохраняет запись', () => {
    it.each([
      ['rating', '-3'],
      ['rating', '7.2'],
      ['rating', 'отлично'],
      ['reviews_count', 'много'],
      ['reviews_count', '-10'],
      ['reviews_count', '45.5'],
      ['phone', '8 (925) abc-12-34'],
      ['phone', '+7'],
      ['site', 'https://'],
    ])('%s = «%s» → NULL и запись об аномалии', (field, value) => {
      const outcome = normalizer.normalize(
        row({
          id: 'c_000999',
          name: 'ООО «Тест»',
          category: 'Логистика',
          city: 'Москва',
          address: 'ул. Мира, д. 1',
          rating: '4.0',
          reviews_count: '10',
          site: 'https://example.ru',
          phone: '+7 (916) 123-45-67',
          [field]: value,
        }),
        anomalies,
      );

      expect(outcome.ok).toBe(true);
      expect(kinds()).toContain(AnomalyKind.InvalidFieldValue);
    });
  });

  describe('различает битое значение и нестандартную запись пустоты', () => {
    it.each([
      ['rating', 'N/A'],
      ['site', 'нет сайта'],
      ['reviews_count', '—'],
    ])('%s = «%s» → NULL без претензий к разбору, но с пометкой в отчёте', (field, value) => {
      const outcome = normalizer.normalize(
        row({
          id: 'c_000998',
          name: 'ООО «Тест»',
          category: 'Логистика',
          city: 'Москва',
          address: 'ул. Мира, д. 1',
          rating: '4.0',
          reviews_count: '10',
          site: 'https://example.ru',
          phone: '+7 (916) 123-45-67',
          [field]: value,
        }),
        anomalies,
      );

      expect(outcome.ok).toBe(true);
      expect(kinds()).toContain(AnomalyKind.NonStandardNullMarker);
      expect(kinds()).not.toContain(AnomalyKind.InvalidFieldValue);
    });
  });

  it('сохраняет сырой телефон, который не удалось разобрать', () => {
    const outcome = normalizer.normalize(
      row({
        id: 'c_001004',
        name: 'ООО «Дельта Строй»',
        category: 'Оптовая торговля',
        city: 'Краснодар',
        address: 'ул. Центральная, д. 65',
        rating: '4.3',
        reviews_count: '12',
        site: '',
        phone: '8 (925) abc-12-34',
      }),
      anomalies,
    );

    expect(outcome.ok).toBe(true);

    if (!outcome.ok) {
      return;
    }

    expect(outcome.company.phoneE164).toBeNull();
    expect(outcome.company.phoneIsValid).toBe(false);
    // Данные не выбрасываем: сырое значение остаётся для ручного разбора.
    expect(outcome.company.phoneRaw).toBe('8 (925) abc-12-34');
  });

  it('«нет сайта» — это отсутствие сайта, а не битое значение', () => {
    const outcome = normalizer.normalize(
      row({
        id: 'c_001064',
        name: 'ООО «Без сайта»',
        category: 'Клининг',
        city: 'Омск',
        address: 'ул. Мира, д. 3',
        rating: '4.0',
        reviews_count: '5',
        site: 'нет сайта',
        phone: '',
      }),
      anomalies,
    );

    expect(outcome.ok).toBe(true);

    if (!outcome.ok) {
      return;
    }

    expect(outcome.company.website).toBeNull();
    expect(outcome.company.websiteIsValid).toBe(false);
    expect(kinds()).not.toContain(AnomalyKind.InvalidFieldValue);
  });

  it('исправляет опечатку в схеме URL и помечает починку', () => {
    const outcome = normalizer.normalize(
      row({
        id: 'c_001020',
        name: 'ООО «Синтез Сервис»',
        category: 'Логистика',
        city: 'Казань',
        address: 'ул. Мира, д. 4',
        rating: '4.0',
        reviews_count: '5',
        site: 'htp://sintez-service-453.ru',
        phone: '',
      }),
      anomalies,
    );

    expect(outcome.ok).toBe(true);

    if (!outcome.ok) {
      return;
    }

    expect(outcome.company.website).toBe('http://sintez-service-453.ru');
    expect(outcome.company.websiteIsValid).toBe(true);
    expect(kinds()).toContain(AnomalyKind.RepairedFieldValue);
  });

  it('отклоняет полностью пустую строку', () => {
    const outcome = normalizer.normalize(
      row({
        id: '',
        name: '',
        category: '',
        city: '',
        address: '',
        rating: '',
        reviews_count: '',
        site: '',
        phone: '',
      }),
      anomalies,
    );

    expect(outcome.ok).toBe(false);
    expect(kinds()).toEqual([AnomalyKind.EmptyRow]);
  });

  it('отклоняет строку без названия, но фиксирует причину', () => {
    const outcome = normalizer.normalize(
      row({
        id: 'c_002000',
        name: '   ',
        category: 'Логистика',
        city: 'Москва',
        address: 'ул. Мира, д. 1',
        rating: '4.0',
        reviews_count: '1',
        site: '',
        phone: '',
      }),
      anomalies,
    );

    expect(outcome.ok).toBe(false);
    expect(!outcome.ok && outcome.reasons).toContain('пустое название');
    expect(kinds()).toContain(AnomalyKind.MissingRequiredField);
  });

  it('не проглатывает хвостовой пробел в названии города молча', () => {
    // «Москва » из review.csv. Пробел обрезается, но факт обязан попасть
    // в отчёт: именно из-за такого мусора в справочнике плодятся близнецы.
    const outcome = normalizer.normalize(
      row({
        id: 'c_001100',
        name: 'ООО «Пробел»',
        category: 'Логистика',
        city: 'Москва ',
        address: 'ул. Мира, д. 1',
        rating: '4.0',
        reviews_count: '10',
        site: '',
        phone: '',
      }),
      anomalies,
    );

    expect(outcome.ok).toBe(true);
    expect(outcome.ok && outcome.company.city).toBe('Москва');
    expect(kinds()).toContain(AnomalyKind.WhitespacePadding);
  });

  it('замечает отзывы без оценки', () => {
    normalizer.normalize(
      row({
        id: 'c_001045',
        name: 'ООО «Ритм Медиа»',
        category: 'Строительная компания',
        city: 'Пермь',
        address: 'ул. Советская, д. 49',
        rating: '',
        reviews_count: '5',
        site: '',
        phone: '+7 (343) 771-40-26',
      }),
      anomalies,
    );

    expect(kinds()).toContain(AnomalyKind.LogicalInconsistency);
  });

  it('замечает оценку при нулевом числе отзывов', () => {
    normalizer.normalize(
      row({
        id: 'c_001018',
        name: 'ООО «Ноль отзывов»',
        category: 'Пекарня',
        city: 'Тула',
        address: 'ул. Мира, д. 7',
        rating: '4.5',
        reviews_count: '0',
        site: '',
        phone: '',
      }),
      anomalies,
    );

    expect(kinds()).toContain(AnomalyKind.LogicalInconsistency);
  });

  it('строит ключ дедупликации, склеивающий ободранное название', () => {
    const bare = normalizer.normalize(
      row({
        id: 'c_900008',
        name: 'АО Флагман Лаб',
        category: 'Бухгалтерские услуги',
        city: 'Пермь',
        address: 'ул. Южная, д. 113',
        rating: '4.8',
        reviews_count: '33',
        site: 'https://flagman-lab-170.ru',
        phone: '+7 (343) 595-91-51',
      }),
      anomalies,
    );

    const quoted = normalizer.normalize(
      row({
        id: 'c_000229',
        name: 'АО «Флагман Лаб»',
        category: 'Бухгалтерские услуги',
        city: 'Пермь',
        address: 'ул. Южная, д. 113',
        rating: 4.8,
        reviews_count: 33,
        site: 'https://flagman-lab-170.ru',
        phone: '+7 (343) 595-91-51',
      }),
      anomalies,
    );

    expect(bare.ok && quoted.ok).toBe(true);

    if (!bare.ok || !quoted.ok) {
      return;
    }

    expect(bare.company.dedupKey).toBe(quoted.company.dedupKey);
    expect(bare.company.sourceId).not.toBe(quoted.company.sourceId);
  });
});
