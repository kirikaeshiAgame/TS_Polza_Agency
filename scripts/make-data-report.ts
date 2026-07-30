/**
 * Собирает REPORT.md — краткий отчёт по данным для задачи 3.
 *
 * Запуск: npm run report:data
 */
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { FORMS, pluralizeRu, withCount } from '../src/domain/shared/pluralizeRu';
import { createAppContext } from '../src/infrastructure/composition';
import type {
  FieldCompleteness,
  ImportRunSummary,
} from '../src/infrastructure/repositories/PgReportRepository';
import { PgReportRepository } from '../src/infrastructure/repositories/PgReportRepository';

import { renderMarkdownTable } from './support/renderTable';
import { runScript } from './support/runScript';

const SOURCE_LABELS: Readonly<Record<string, string>> = {
  json_pages: 'JSON-выгрузка (page_001…page_020.json)',
  review_csv: 'review.csv',
};

await runScript('Отчёт по данным', async () => {
  const context = createAppContext();
  const reports = new PgReportRepository(context.pool);

  const [runs, completeness, bySource, invalidPhones, queries] = await Promise.all([
    reports.latestImportRuns(),
    reports.fieldCompleteness(),
    reports.companiesBySource(),
    reports.invalidPhoneSamples(),
    context.analyticsRepository.runAll(),
  ]);

  if (runs.length === 0) {
    throw new Error('В базе нет прогонов загрузки. Сначала выполните: npm run data:import:all');
  }

  const total = completeness[0]?.total ?? 0;
  const csvRun = runs.find((run) => run.source === 'review_csv');
  const jsonRun = runs.find((run) => run.source === 'json_pages');

  const lines: string[] = [
    '# Отчёт по данным',
    '',
    '> Файл генерируется командой `npm run report:data` из текущего состояния базы.',
    '> Перечень найденных странностей — в [ANOMALIES.md](ANOMALIES.md).',
    '',
    `В базе **${total}** ${pluralizeRu(total, FORMS.company)}.`,
    '',
    '## Что было загружено',
    '',
    '| Источник | Прочитано строк | Уникальных компаний добавлено | Отброшено как дубли | Отклонено |',
    '| --- | --- | --- | --- | --- |',
    ...runs.map(
      (run) =>
        `| ${SOURCE_LABELS[run.source] ?? run.source} | ${run.rowsRead} | ${run.rowsInserted} | ` +
        `${run.rowsDeduplicated} | ${run.rowsRejected} |`,
    ),
    '',
    ...jsonSection(jsonRun),
    ...csvSection(csvRun),
    '## Откуда пришли компании',
    '',
    '| Источник первого появления | Компаний |',
    '| --- | --- |',
    ...[...bySource.entries()].map(
      ([source, count]) => `| ${SOURCE_LABELS[source] ?? source} | ${count} |`,
    ),
    '',
    '## Полнота и качество полей',
    '',
    'Это ответ на вопрос «какого качества база»: до какой доли компаний реально можно',
    'дотянуться и по каким разрезам их можно считать.',
    '',
    '| Поле | Заполнено | Доля |',
    '| --- | --- | --- |',
    ...completeness.map(
      (row) => `| ${row.field} | ${row.filled} из ${row.total} | ${share(row)} |`,
    ),
    '',
    ...invalidPhoneSection(invalidPhones),
    '## Аналитические запросы задания',
    '',
    'Запросы лежат в [db/queries.sql](db/queries.sql), выполняются командой `npm run db:queries`.',
    '',
    ...queries.flatMap((outcome) => [
      `### ${outcome.query.name}`,
      '',
      outcome.query.description,
      '',
      renderMarkdownTable(outcome.rows),
      '',
    ]),
  ];

  const path = resolve(process.cwd(), 'REPORT.md');

  await writeFile(path, `${lines.join('\n')}\n`, 'utf8');

  context.logger.info(`REPORT.md обновлён: в базе ${withCount(total, FORMS.company)}`);
});

function jsonSection(run: ImportRunSummary | undefined): string[] {
  if (!run) {
    return [];
  }

  return [
    '### JSON-выгрузка',
    '',
    `Конверт каждой страницы объявляет \`total: ${run.rowsRead}\`, и ровно столько записей`,
    `прочитано (20 файлов по 50). Но уникальных компаний — **${run.rowsInserted}**:`,
    `${withCount(run.rowsDeduplicated, FORMS.row)} повторяются в выгрузке байт в байт.`,
    'То есть заявленный размер выгрузки и реальное число компаний в ней не совпадают,',
    `а загрузка «в лоб» дала бы ${withCount(run.rowsDeduplicated, FORMS.row)} лишних.`,
    '',
  ];
}

function csvSection(run: ImportRunSummary | undefined): string[] {
  if (!run) {
    return [];
  }

  return [
    '### review.csv',
    '',
    'Файл назван так, будто содержит отзывы, но по факту это та же схема компаний:',
    'девять колонок `id, name, category, city, address, rating, reviews_count, site, phone`,',
    'ни текста отзыва, ни автора, ни даты. Это не «свежая выгрузка отзывов», а вторая',
    'выгрузка справочника компаний — в основном с новыми записями.',
    '',
    `Из ${run.rowsRead} строк: **${run.rowsInserted}** новых компаний, **${run.rowsUpdated}** совпали`,
    `по идентификатору с уже загруженными (данные обновлены), **${run.rowsDeduplicated}** отброшены`,
    `как дубли, **${run.rowsRejected}** отклонены как пустые.`,
    '',
    'Отдельно стоит отметить: часть дублей приехала под **новыми** идентификаторами',
    '(`c_900006`…`c_900011`) и отличается только оформлением названия. Дедупликация',
    'по `id` их бы не поймала — см. [ANOMALIES.md](ANOMALIES.md).',
    '',
  ];
}

function invalidPhoneSection(samples: readonly { sourceId: string; raw: string }[]): string[] {
  if (samples.length === 0) {
    return [];
  }

  return [
    '### Телефоны, не прошедшие валидацию',
    '',
    'Такие значения не выбрасываются: они сохраняются в колонке `phone_raw`, чтобы',
    'их можно было разобрать вручную или предъявить поставщику данных.',
    '',
    '| Компания | Значение в выгрузке |',
    '| --- | --- |',
    ...samples.map((sample) => `| \`${sample.sourceId}\` | \`${sample.raw}\` |`),
    '',
  ];
}

function share(row: FieldCompleteness): string {
  if (row.total === 0) {
    return '—';
  }

  return `${((100 * row.filled) / row.total).toFixed(1)} %`;
}
