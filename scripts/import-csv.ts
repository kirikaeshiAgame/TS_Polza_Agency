/**
 * Задача 3: загрузка «свежей» выгрузки review.csv в ту же базу.
 *
 * Запуск: npm run data:import:csv
 *
 * Справочник для канонизации берётся из базы — то есть из уже загруженной
 * «чистой» JSON-выгрузки. Именно поэтому порядок загрузок важен: без готового
 * справочника «Санкат-Петербург» выглядел бы как новый город, а не как опечатка,
 * и в базе оказалось бы два Санкт-Петербурга.
 */
import { formatImportReport } from '../src/application/import/ImportReport';
import {
  createAppContext,
  createCsvSource,
  createImportUseCase,
} from '../src/infrastructure/composition';

import { runScript } from './support/runScript';

await runScript('Загрузка review.csv', async () => {
  const context = createAppContext();
  const vocabulary = await context.companyRepository.readVocabulary();

  if (vocabulary.cities.length === 0) {
    context.logger.warn(
      'Справочник городов пуст: похоже, JSON-выгрузка ещё не загружена. ' +
        'Сначала выполните npm run data:import:json, иначе опечатки в названиях ' +
        'городов будут приняты за новые города.',
    );
  }

  const source = createCsvSource(context);
  const report = await createImportUseCase(context, vocabulary).execute(source);

  console.log(formatImportReport(report));
});
