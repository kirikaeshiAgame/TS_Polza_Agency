import { resolve } from 'node:path';

import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ImportCompaniesUseCase } from '@/application/import/ImportCompaniesUseCase';
import type { ImportReport } from '@/application/import/ImportReport';
import { VocabularyBuilder } from '@/application/import/VocabularyBuilder';
import { AnomalyKind } from '@/domain/anomaly/Anomaly';
import { closePool } from '@/infrastructure/db/pool';
import { SilentLogger } from '@/infrastructure/logging/ConsoleLogger';
import { PgCompanyRepository } from '@/infrastructure/repositories/PgCompanyRepository';
import { CsvFileSource } from '@/infrastructure/sources/CsvFileSource';
import { JsonPageDirectorySource } from '@/infrastructure/sources/JsonPageDirectorySource';

import { countRows, resetDatabase, scalar } from './support/database';

const DATA_PACK = resolve(process.cwd(), 'data_pack');

/**
 * Полный прогон загрузки против настоящего Postgres.
 *
 * Проверяются не отдельные функции, а именно то, что нельзя проверить unit-тестом:
 * что SQL выполняется, ограничения схемы не нарушены, upsert действительно
 * идемпотентен, а дубли под новыми идентификаторами не создают лишних компаний.
 *
 * Ожидаемые числа взяты не «из головы»: 1000 строк в JSON-выгрузке при 994
 * уникальных идентификаторах и 207 строк в CSV — это свойства приложенных данных,
 * и если они изменятся, тест обязан упасть.
 */
describe('Загрузка выгрузок в PostgreSQL', () => {
  const logger = new SilentLogger();

  let pool: Pool;
  let repository: PgCompanyRepository;
  let jsonReport: ImportReport;
  let csvReport: ImportReport;

  beforeAll(async () => {
    pool = await resetDatabase();
    repository = new PgCompanyRepository(pool);

    const jsonSource = new JsonPageDirectorySource(DATA_PACK, logger);
    const vocabularyBuilder = new VocabularyBuilder();
    const vocabulary = await vocabularyBuilder.fromSource(jsonSource);

    jsonReport = await new ImportCompaniesUseCase({
      repository,
      logger,
      knownCities: vocabulary.cities,
      knownCategories: vocabulary.categories,
    }).execute(jsonSource);

    // Справочник для CSV читается из базы — как в боевом скрипте import-csv.
    const fromDatabase = await repository.readVocabulary();

    csvReport = await new ImportCompaniesUseCase({
      repository,
      logger,
      knownCities: fromDatabase.cities,
      knownCategories: fromDatabase.categories,
    }).execute(new CsvFileSource(resolve(DATA_PACK, 'review.csv'), logger));
  }, 180_000);

  afterAll(async () => {
    await closePool();
  });

  describe('JSON-выгрузка', () => {
    it('читает все 1000 строк из 20 страниц', () => {
      expect(jsonReport.rowsRead).toBe(1000);
    });

    it('загружает 994 компании: шесть строк — полные дубликаты', () => {
      expect(jsonReport.rowsInserted).toBe(994);
      expect(jsonReport.rowsDeduplicated).toBe(6);
      expect(jsonReport.rowsRejected).toBe(0);
    });

    it('не отбрасывает ни одной строки: данные в JSON чистые', () => {
      expect(jsonReport.anomaliesByKind.get(AnomalyKind.InvalidFieldValue)).toBeUndefined();
      expect(jsonReport.anomaliesByKind.get(AnomalyKind.Mojibake)).toBeUndefined();
    });

    it('наполняет справочники городов и категорий', async () => {
      await expect(countRows(pool, 'cities')).resolves.toBe(20);
      await expect(countRows(pool, 'categories')).resolves.toBe(22);
    });
  });

  describe('review.csv', () => {
    it('читает все 207 строк', () => {
      expect(csvReport.rowsRead).toBe(207);
    });

    it('добавляет 190 новых компаний', () => {
      expect(csvReport.rowsInserted).toBe(190);
    });

    it('обновляет 6 компаний, совпавших по идентификатору с JSON-выгрузкой', () => {
      expect(csvReport.rowsUpdated).toBe(6);
    });

    it('отклоняет 2 полностью пустые строки', () => {
      expect(csvReport.rowsRejected).toBe(2);
      expect(csvReport.anomaliesByKind.get(AnomalyKind.EmptyRow)).toBe(2);
    });

    it('сохраняет содержимое отклонённых строк целиком', async () => {
      await expect(countRows(pool, 'rejected_rows')).resolves.toBe(2);
    });

    it('ловит 6 дублей, приехавших под новыми идентификаторами', () => {
      expect(csvReport.anomaliesByKind.get(AnomalyKind.SoftDuplicate)).toBe(6);
    });

    it('не создаёт вторых записей для этих дублей', async () => {
      // Идентификаторы c_900006…c_900011 не должны появиться в companies:
      // они существуют только как псевдонимы уже загруженных компаний.
      const asCompanies = await scalar<number>(
        pool,
        `SELECT count(*)::bigint FROM companies WHERE source_id LIKE 'c_9%'`,
      );
      const asAliases = await countRows(pool, 'company_source_aliases');

      expect(asCompanies).toBe(0);
      expect(asAliases).toBe(6);
    });

    it('чинит кодировку названия и города', async () => {
      const name = await scalar<string>(
        pool,
        `SELECT name FROM companies WHERE source_id = 'c_001008'`,
      );
      const city = await scalar<string>(
        pool,
        `SELECT ci.name
           FROM companies AS c JOIN cities AS ci ON ci.id = c.city_id
          WHERE c.source_id = 'c_001128'`,
      );

      expect(name).toBe('ООО «Заря Тех»');
      expect(city).toBe('Санкт-Петербург');
    });

    it('восстанавливает строку со съехавшими колонками', async () => {
      const { rows } = await pool.query<{
        city: string | null;
        address: string | null;
        category: string | null;
      }>(
        `SELECT ci.name AS city, c.address, cat.name AS category
           FROM companies AS c
           LEFT JOIN cities AS ci      ON ci.id = c.city_id
           LEFT JOIN categories AS cat ON cat.id = c.category_id
          WHERE c.source_id = 'c_001015'`,
      );

      expect(rows[0]).toEqual({
        city: 'Пермь',
        address: 'ул. Советская, д. 89, офис 43',
        category: null,
      });
    });

    it('не заводит вторую «Москву» из-за вариантов написания', async () => {
      const moscowLike = await scalar<number>(
        pool,
        `SELECT count(*)::bigint FROM cities WHERE lower(name) LIKE '%моск%' OR lower(name) = 'moscow'`,
      );

      expect(moscowLike).toBe(1);
    });

    it('не заводит второй Санкт-Петербург из-за опечатки', async () => {
      const spbLike = await scalar<number>(
        pool,
        `SELECT count(*)::bigint FROM cities WHERE name LIKE 'Сан%Петербург'`,
      );

      expect(spbLike).toBe(1);
    });

    it('обесценивает битые значения, но компанию сохраняет', async () => {
      const { rows } = await pool.query<{
        rating: number | null;
        reviews_count: number;
        phone_e164: string | null;
        phone_raw: string | null;
      }>(
        `SELECT rating, reviews_count, phone_e164, phone_raw
           FROM companies WHERE source_id = 'c_001004'`,
      );

      // «8 (925) abc-12-34»: телефон не разобран, но сырое значение сохранено.
      expect(rows[0]?.phone_e164).toBeNull();
      expect(rows[0]?.phone_raw).toBe('8 (925) abc-12-34');
    });
  });

  describe('состояние базы после двух загрузок', () => {
    it('содержит 1184 компании', async () => {
      await expect(countRows(pool, 'companies')).resolves.toBe(1184);
    });

    it('не нарушает ни одного ограничения схемы', async () => {
      const broken = await scalar<number>(
        pool,
        `SELECT count(*)::bigint
           FROM companies
          WHERE (rating IS NOT NULL AND (rating < 0 OR rating > 5))
             OR reviews_count < 0
             OR btrim(name) = ''
             OR (phone_e164 IS NOT NULL AND phone_e164 !~ '^\\+7[0-9]{10}$')`,
      );

      expect(broken).toBe(0);
    });

    it('помечает валидными только настоящие сайты', async () => {
      const badlyMarked = await scalar<number>(
        pool,
        `SELECT count(*)::bigint
           FROM companies
          WHERE website_is_valid
            AND (website IS NULL OR website !~ '^https?://[^/]+\\.[^/]+')`,
      );

      expect(badlyMarked).toBe(0);
    });

    it('фиксирует оба прогона в протоколе загрузок', async () => {
      const { rows } = await pool.query<{ source: string; status: string }>(
        `SELECT source, status FROM import_runs ORDER BY started_at`,
      );

      expect(rows).toEqual([
        { source: 'json_pages', status: 'succeeded' },
        { source: 'review_csv', status: 'succeeded' },
      ]);
    });
  });

  describe('идемпотентность', () => {
    it('повторная загрузка обеих выгрузок не добавляет ни одной компании', async () => {
      const before = await countRows(pool, 'companies');
      const aliasesBefore = await countRows(pool, 'company_source_aliases');

      const vocabulary = await repository.readVocabulary();
      const useCase = new ImportCompaniesUseCase({
        repository,
        logger,
        knownCities: vocabulary.cities,
        knownCategories: vocabulary.categories,
      });

      const secondJson = await useCase.execute(new JsonPageDirectorySource(DATA_PACK, logger));
      const secondCsv = await useCase.execute(
        new CsvFileSource(resolve(DATA_PACK, 'review.csv'), logger),
      );

      expect(secondJson.rowsInserted).toBe(0);
      expect(secondCsv.rowsInserted).toBe(0);
      await expect(countRows(pool, 'companies')).resolves.toBe(before);
      await expect(countRows(pool, 'company_source_aliases')).resolves.toBe(aliasesBefore);
    }, 180_000);
  });
});
