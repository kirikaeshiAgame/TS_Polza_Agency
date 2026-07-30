/**
 * Выполняет аналитические запросы из db/queries.sql и печатает результат.
 *
 * Запуск: npm run db:queries
 *         npm run db:queries -- --markdown   (готовые таблицы для README)
 */
import { createAppContext } from '../src/infrastructure/composition';
import type { QueryOutcome } from '../src/infrastructure/repositories/PgAnalyticsRepository';

import { runScript } from './support/runScript';
import { renderMarkdownTable, renderTextTable } from './support/renderTable';

const asMarkdown = process.argv.includes('--markdown');

await runScript('Аналитические запросы', async () => {
  const context = createAppContext();
  const outcomes = await context.analyticsRepository.runAll();

  if (outcomes.length === 0) {
    throw new Error('В db/queries.sql не найдено ни одного запроса с маркером «-- name:»');
  }

  for (const outcome of outcomes) {
    console.log(asMarkdown ? formatMarkdown(outcome) : formatText(outcome));
  }
});

function formatText(outcome: QueryOutcome): string {
  const header = `\n=== ${outcome.query.name} (${outcome.rows.length} строк, ${outcome.durationMs} мс)`;
  const description = outcome.query.description === '' ? '' : `\n${outcome.query.description}`;

  return `${header}${description}\n\n${renderTextTable(outcome.rows)}`;
}

function formatMarkdown(outcome: QueryOutcome): string {
  const description = outcome.query.description === '' ? '' : `\n${outcome.query.description}\n`;

  return `\n### ${outcome.query.name}\n${description}\n${renderMarkdownTable(outcome.rows)}`;
}
