import { resolve } from 'node:path';

import type { Pool } from 'pg';

import { ImportCompaniesUseCase } from '../application/import/ImportCompaniesUseCase';
import { VocabularyBuilder } from '../application/import/VocabularyBuilder';
import { ListCompaniesUseCase } from '../application/query/ListCompaniesUseCase';
import type { Vocabulary } from '../domain/ports/CompanyRepository';
import type { Logger } from '../domain/ports/Logger';

import { getEnv } from './config/env';
import { loadDotEnv } from './config/loadDotEnv';
import { getPool } from './db/pool';
import { ConsoleLogger } from './logging/ConsoleLogger';
import { PgAnalyticsRepository } from './repositories/PgAnalyticsRepository';
import { PgCompanyRepository } from './repositories/PgCompanyRepository';
import { CsvFileSource } from './sources/CsvFileSource';
import { JsonPageDirectorySource } from './sources/JsonPageDirectorySource';

/**
 * Сборка объектов приложения — единственное место, где конкретные реализации
 * встречаются с интерфейсами.
 *
 * Ни один use-case и ни один компонент страницы не создаёт репозиторий сам:
 * зависимости приходят снаружи. Благодаря этому в тестах достаточно подменить
 * реализацию порта, ничего не переписывая.
 */
export interface AppContext {
  readonly pool: Pool;
  readonly logger: Logger;
  readonly companyRepository: PgCompanyRepository;
  readonly analyticsRepository: PgAnalyticsRepository;
  readonly dataPackDir: string;
}

export function createAppContext(logger: Logger = new ConsoleLogger()): AppContext {
  loadDotEnv();

  const env = getEnv();
  const pool = getPool();

  return {
    pool,
    logger,
    companyRepository: new PgCompanyRepository(pool),
    analyticsRepository: new PgAnalyticsRepository(pool),
    dataPackDir: resolve(process.cwd(), env.DATA_PACK_DIR),
  };
}

/** Источник «чистой» постраничной выгрузки. */
export function createJsonSource(context: AppContext): JsonPageDirectorySource {
  return new JsonPageDirectorySource(context.dataPackDir, context.logger);
}

/** Источник «свежей» выгрузки в CSV. */
export function createCsvSource(context: AppContext, fileName = 'review.csv'): CsvFileSource {
  return new CsvFileSource(resolve(context.dataPackDir, fileName), context.logger);
}

export function createImportUseCase(
  context: AppContext,
  vocabulary: Vocabulary,
): ImportCompaniesUseCase {
  return new ImportCompaniesUseCase({
    repository: context.companyRepository,
    logger: context.logger,
    knownCities: vocabulary.cities,
    knownCategories: vocabulary.categories,
  });
}

export function createVocabularyBuilder(): VocabularyBuilder {
  return new VocabularyBuilder();
}

export function createListCompaniesUseCase(context: AppContext): ListCompaniesUseCase {
  return new ListCompaniesUseCase(context.companyRepository);
}
