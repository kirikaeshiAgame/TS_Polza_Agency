import { stringifyUnknown } from '../../src/domain/shared/text';

type Row = Record<string, unknown>;

/**
 * Печать результата запроса таблицей.
 *
 * Своя реализация вместо console.table по двум причинам: нужен вариант
 * в Markdown для README, и нужна корректная ширина колонок для русского
 * текста, который console.table в терминале Windows выравнивает мимо.
 */
export function renderTextTable(rows: readonly Row[]): string {
  if (rows.length === 0) {
    return '(пусто)';
  }

  const columns = Object.keys(rows[0] ?? {});
  const widths = columns.map((column) =>
    Math.max(column.length, ...rows.map((row) => format(row[column]).length)),
  );

  const line = (cells: readonly string[]): string =>
    cells.map((cell, index) => cell.padEnd(widths[index] ?? cell.length)).join('  ');

  const separator = widths.map((width) => '─'.repeat(width)).join('  ');

  return [
    line(columns),
    separator,
    ...rows.map((row) => line(columns.map((column) => format(row[column])))),
  ].join('\n');
}

export function renderMarkdownTable(rows: readonly Row[]): string {
  if (rows.length === 0) {
    return '_(пусто)_';
  }

  const columns = Object.keys(rows[0] ?? {});

  return [
    `| ${columns.join(' | ')} |`,
    `| ${columns.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${columns.map((column) => format(row[column])).join(' | ')} |`),
  ].join('\n');
}

function format(value: unknown): string {
  if (value === null || value === undefined) {
    return '—';
  }

  return stringifyUnknown(value);
}
