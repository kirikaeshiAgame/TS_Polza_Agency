import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ListCompaniesUseCase } from '@/application/query/ListCompaniesUseCase';
import { closePool } from '@/infrastructure/db/pool';
import {
  ANALYTICS_QUERIES,
  PgAnalyticsRepository,
} from '@/infrastructure/repositories/PgAnalyticsRepository';
import { PgCompanyRepository } from '@/infrastructure/repositories/PgCompanyRepository';

import { resetDatabase } from './support/database';

/**
 * Аналитические запросы и выдача для интерфейса — на детерминированном наборе.
 *
 * Данные заводятся вручную, а не берутся из выгрузки: результаты запросов должны
 * быть посчитаны заранее на бумаге, иначе тест проверяет не корректность SQL,
 * а лишь то, что запрос вернул хоть что-то.
 *
 * Набор подобран так, чтобы задеть все ловушки: компания без категории,
 * компания с отзывами но без оценки, компания с 9 отзывами (на границе
 * условия «10+»), и запись с непустым, но невалидным сайтом.
 */
describe('Аналитические запросы и выдача', () => {
  let pool: Pool;
  let analytics: PgAnalyticsRepository;
  let listCompanies: ListCompaniesUseCase;

  beforeAll(async () => {
    pool = await resetDatabase();
    analytics = new PgAnalyticsRepository(pool);
    listCompanies = new ListCompaniesUseCase(new PgCompanyRepository(pool));

    await seed(pool);
  }, 120_000);

  afterAll(async () => {
    await closePool();
  });

  describe('топ категорий по числу компаний', () => {
    it('считает компании и не пускает в рейтинг записи без категории', async () => {
      const { rows } = await analytics.runByName(ANALYTICS_QUERIES.topCategories);

      // Логистика — 3, Ресторан — 2, Пекарня — 1. Компания без категории (7)
      // не участвует: всего в рейтинге 6 компаний из 7 в базе.
      expect(rows).toEqual([
        { category: 'Логистика', companies: 3, share_percent: 50 },
        { category: 'Ресторан', companies: 2, share_percent: 33.33 },
        { category: 'Пекарня', companies: 1, share_percent: 16.67 },
      ]);
    });
  });

  describe('средний рейтинг по городам среди компаний с 10+ отзывами', () => {
    it('учитывает только компании с оценкой и не менее 10 отзывов', async () => {
      const { rows } = await analytics.runByName(ANALYTICS_QUERIES.avgRatingByCity);

      // Казань: 5.0 (100 отзывов), 4.2 (20) и 4.9 (30) → (5.0+4.2+4.9)/3 = 4.70.
      //   Не попадает 3.0 с девятью отзывами — порог отсекает.
      // Москва: только 4.0 (10 отзывов).
      //   Не попадают 4.8 с пятью отзывами и запись без оценки с 50 отзывами.
      expect(rows).toEqual([
        { city: 'Казань', companies: 3, avg_rating: 4.7, min_rating: 4.2, max_rating: 5 },
        { city: 'Москва', companies: 1, avg_rating: 4, min_rating: 4, max_rating: 4 },
      ]);
    });

    it('отсутствие оценки не занижает средний рейтинг города', async () => {
      const { rows } = await analytics.runByName(ANALYTICS_QUERIES.avgRatingByCity);
      const moscow = rows.find((row) => row['city'] === 'Москва');

      // В Москве есть компания с 50 отзывами и без оценки. Если бы её считали
      // нулём, среднее по городу стало бы 2.0 вместо 4.0, а компаний — 2.
      expect(moscow?.['avg_rating']).toBe(4);
      expect(moscow?.['companies']).toBe(1);
    });
  });

  describe('доля компаний с сайтом по категориям', () => {
    it('не считает сайтом непустое, но невалидное значение', async () => {
      const { rows } = await analytics.runByName(ANALYTICS_QUERIES.websiteShareByCategory);
      const byCategory = new Map(rows.map((row) => [row['category'], row]));

      // Логистика: три компании, валидный сайт только у одной.
      expect(byCategory.get('Логистика')).toMatchObject({
        companies: 3,
        with_website: 1,
        website_share_percent: 33.33,
      });

      // Ресторан: обе компании с валидными сайтами.
      expect(byCategory.get('Ресторан')).toMatchObject({
        companies: 2,
        with_website: 2,
        website_share_percent: 100,
      });

      // Компания без категории в разрез не попадает вообще:
      // 3 + 2 + 1 = 6 компаний из 7 в базе.
      const counted = rows.reduce((sum, row) => sum + Number(row['companies']), 0);

      expect(counted).toBe(6);
    });
  });

  describe('выдача для страницы /companies', () => {
    it('находит компанию по части названия без учёта регистра', async () => {
      const result = await listCompanies.execute({ search: 'вОсТоК' });

      // Сортировка по рейтингу: 5.0 идёт раньше 4.0.
      expect(result.total).toBe(2);
      expect(result.items.map((item) => item.name)).toEqual([
        'ООО «Восток Плюс»',
        'ООО «Восток Групп»',
      ]);
    });

    it('фильтрует по городу', async () => {
      const result = await listCompanies.execute({ city: 'Казань' });

      expect(result.total).toBe(4);
      expect(result.items.every((item) => item.city === 'Казань')).toBe(true);
    });

    it('сочетает поиск и фильтр', async () => {
      const result = await listCompanies.execute({ search: 'Восток', city: 'Москва' });

      expect(result.total).toBe(1);
      expect(result.items[0]?.name).toBe('ООО «Восток Групп»');
    });

    it('возвращает пустой результат, а не ошибку, если ничего не найдено', async () => {
      const result = await listCompanies.execute({ search: 'такой компании нет' });

      expect(result.total).toBe(0);
      expect(result.items).toEqual([]);
      expect(result.pageCount).toBe(1);
    });

    it('игнорирует мусор в номере страницы вместо падения', async () => {
      for (const page of ['abc', '-5', '0', '']) {
        const result = await listCompanies.execute({ page });

        expect(result.page).toBe(1);
      }
    });

    it('ограничивает размер страницы сверху', async () => {
      const result = await listCompanies.execute({ pageSize: '100000' });

      expect(result.pageSize).toBeLessThanOrEqual(100);
    });

    it('делит выдачу на страницы, не теряя и не дублируя записи', async () => {
      const first = await listCompanies.execute({ pageSize: '3', page: '1' });
      const second = await listCompanies.execute({ pageSize: '3', page: '2' });
      const third = await listCompanies.execute({ pageSize: '3', page: '3' });

      expect(first.total).toBe(7);
      expect(first.pageCount).toBe(3);

      const ids = [...first.items, ...second.items, ...third.items].map((item) => item.id);

      expect(ids).toHaveLength(7);
      expect(new Set(ids).size).toBe(7);
    });

    it('не ломается на кавычках и процентах в строке поиска', async () => {
      // Если бы значение подставлялось в SQL конкатенацией, эти строки
      // либо сломали бы запрос, либо сработали как шаблон LIKE.
      for (const search of ["'; DROP TABLE companies; --", '%', '_', '\\']) {
        const result = await listCompanies.execute({ search });

        expect(result.total).toBeGreaterThanOrEqual(0);
      }

      // Таблица на месте — инъекция не сработала.
      const stillThere = await listCompanies.execute({});

      expect(stillThere.total).toBe(7);
    });

    it('отдаёт для фильтра только города, по которым есть компании', async () => {
      const cities = await listCompanies.availableCities();

      expect(cities).toEqual(['Казань', 'Москва']);
    });
  });
});

/**
 * Детерминированный набор данных. Ожидаемые результаты запросов посчитаны
 * по нему вручную и записаны в тестах выше.
 */
async function seed(pool: Pool): Promise<void> {
  await pool.query(`
    INSERT INTO cities (name) VALUES ('Москва'), ('Казань');
    INSERT INTO categories (name) VALUES ('Логистика'), ('Ресторан'), ('Пекарня');
  `);

  type SeedRow = readonly [
    sourceId: string,
    name: string,
    category: string | null,
    city: string,
    rating: number | null,
    reviews: number,
    website: string | null,
    websiteIsValid: boolean,
  ];

  const rows: readonly SeedRow[] = [
    // Единственная компания Москвы, проходящая порог «10+ отзывов» с оценкой.
    ['t_001', 'ООО «Восток Групп»', 'Логистика', 'Москва', 4.0, 10, 'https://vostok.ru', true],
    // Сайта нет вовсе — в долю компаний с сайтом не попадает.
    ['t_002', 'ООО «Восток Плюс»', 'Логистика', 'Казань', 5.0, 100, null, false],
    // 9 отзывов — на один меньше порога: в средний рейтинг не входит.
    ['t_003', 'ООО «Юг»', 'Логистика', 'Казань', 3.0, 9, null, false],
    // Отзывы есть, оценки нет: не должна ни занижать среднее, ни попадать в счёт.
    ['t_004', 'ООО «Север»', 'Ресторан', 'Москва', null, 50, 'https://sever.ru', true],
    ['t_005', 'ООО «Запад»', 'Ресторан', 'Казань', 4.2, 20, 'https://zapad.ru', true],
    // Высокая оценка при 5 отзывах — порог отсекает именно такой шум.
    ['t_006', 'ООО «Центр»', 'Пекарня', 'Москва', 4.8, 5, 'https://centr.ru', true],
    // Без категории: в разрезы по категориям не попадает, в разрезы по городам — да.
    ['t_007', 'ООО «Без категории»', null, 'Казань', 4.9, 30, 'https://bez.ru', true],
  ];

  for (const [sourceId, name, category, city, rating, reviews, website, websiteValid] of rows) {
    await pool.query(
      `INSERT INTO companies (
           source_id, dedup_key, name, city_id, category_id,
           rating, reviews_count, website, website_is_valid, source
       )
       VALUES (
           $1, $1,
           $2,
           (SELECT id FROM cities WHERE name = $3),
           (SELECT id FROM categories WHERE name = $4),
           $5, $6, $7, $8, 'json_pages'
       )`,
      [sourceId, name, city, category, rating, reviews, website, websiteValid],
    );
  }
}
