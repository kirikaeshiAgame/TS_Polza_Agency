/**
 * Задача 1: загрузка постраничной JSON-выгрузки в PostgreSQL.
 *
 * Запуск: npm run data:import:json
 *
 * Порядок работы:
 *   1) первый проход по файлам строит справочник городов и категорий;
 *   2) второй проход загружает компании, приводя значения к этому справочнику.
 *
 * Два прохода вместо одного нужны потому, что справочник — часть данных,
 * а не константа в коде: понять, что значение написано с опечаткой, можно
 * только зная, как выглядят остальные значения того же поля.
 */
import { formatImportReport } from '../src/application/import/ImportReport';
import {
  createAppContext,
  createImportUseCase,
  createJsonSource,
  createVocabularyBuilder,
} from '../src/infrastructure/composition';

import { runScript } from './support/runScript';

await runScript('Загрузка JSON-выгрузки', async () => {
  const context = createAppContext();
  const source = createJsonSource(context);

  const vocabularyBuilder = createVocabularyBuilder();
  const fromSource = await vocabularyBuilder.fromSource(source);
  const fromDatabase = await context.companyRepository.readVocabulary();
  const vocabulary = vocabularyBuilder.merge(fromDatabase, fromSource);

  context.logger.info(
    `Справочник: городов ${vocabulary.cities.length}, ` +
      `категорий ${vocabulary.categories.length}`,
  );

  const report = await createImportUseCase(context, vocabulary).execute(source);

  console.log(formatImportReport(report));
});
