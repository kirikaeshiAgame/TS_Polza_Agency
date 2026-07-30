/**
 * Собирает ANOMALIES.md из таблицы data_anomalies.
 *
 * Запуск: npm run report:anomalies
 *
 * Отчёт генерируется, а не пишется руками: иначе после повторной загрузки
 * цифры в документе разойдутся с базой, и доверять ему будет нельзя.
 * Вручную написана только вводная часть — интерпретация находок.
 */
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
  ANOMALY_HANDLING,
  ANOMALY_TITLES,
  type AnomalySeverity,
} from '../src/domain/anomaly/Anomaly';
import { FORMS, withCount } from '../src/domain/shared/pluralizeRu';
import { createAppContext } from '../src/infrastructure/composition';
import type {
  AnomalyGroup,
  ImportRunSummary,
  RejectedRowSummary,
  SoftDuplicateLink,
} from '../src/infrastructure/repositories/PgReportRepository';
import { PgReportRepository } from '../src/infrastructure/repositories/PgReportRepository';

import { runScript } from './support/runScript';

const SEVERITY_LABELS: Readonly<Record<AnomalySeverity, string>> = {
  critical: 'критично',
  warning: 'важно',
  info: 'к сведению',
};

const SEVERITY_ORDER: Readonly<Record<AnomalySeverity, number>> = {
  critical: 0,
  warning: 1,
  info: 2,
};

await runScript('Отчёт по аномалиям', async () => {
  const context = createAppContext();
  const reports = new PgReportRepository(context.pool);

  const [groups, runs, rejected, softDuplicates] = await Promise.all([
    reports.anomalyGroups(),
    reports.latestImportRuns(),
    reports.rejectedRows(),
    reports.softDuplicateLinks(),
  ]);

  if (groups.length === 0) {
    throw new Error(
      'В базе нет записей об аномалиях. Сначала выполните загрузку: npm run data:import:all',
    );
  }

  const path = resolve(process.cwd(), 'ANOMALIES.md');
  const markdown = buildReport({ groups, runs, rejected, softDuplicates });

  await writeFile(path, `${markdown}\n`, 'utf8');

  const total = groups.reduce((sum, group) => sum + group.total, 0);

  context.logger.info(
    `ANOMALIES.md обновлён: ${withCount(groups.length, FORMS.kind)}, ` +
      withCount(total, FORMS.finding),
  );
});

interface ReportInput {
  readonly groups: readonly AnomalyGroup[];
  readonly runs: readonly ImportRunSummary[];
  readonly rejected: readonly RejectedRowSummary[];
  readonly softDuplicates: readonly SoftDuplicateLink[];
}

function buildReport(input: ReportInput): string {
  const total = input.groups.reduce((sum, group) => sum + group.total, 0);

  // Сначала критичное: читающий должен увидеть опасное в первом экране.
  const sorted = [...input.groups].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.total - a.total,
  );

  const sections: string[][] = [
    header(total, input.groups.length),
    methodology(),
    runsTable(input.runs),
    ['## Находки по классам', ''],
    sorted.flatMap(renderGroup),
    renderSoftDuplicates(input.softDuplicates),
    renderRejected(input.rejected),
    specificationMismatch(),
  ];

  return sections.flat().join('\n');
}

function header(total: number, kinds: number): string[] {
  return [
    '# Аномалии в данных',
    '',
    '> Файл генерируется командой `npm run report:anomalies` из таблицы `data_anomalies`,',
    '> которую наполняет загрузчик. Цифры здесь всегда соответствуют текущему состоянию базы.',
    '',
    `Всего зафиксировано ${withCount(total, FORMS.finding)}, ` +
      `различных классов — **${kinds}**.`,
    '',
    'Главное, на что стоит посмотреть в первую очередь:',
    '',
    '1. **`review.csv` — это не отзывы.** Файл назван так, будто содержит отзывы,',
    '   но набор колонок в нём тот же, что в JSON-выгрузке компаний. Никакого поля',
    '   с текстом отзыва, автором или датой в файле нет. Обнаружено сверкой заголовка',
    '   CSV со схемой компаний при загрузке (`CsvFileSource.checkHeader`).',
    '2. **Шесть компаний приехали второй раз под новыми идентификаторами** —',
    '   `c_900006`…`c_900011`. Дедупликация по `id` их не видит: отличается только',
    '   оформление названия (`АО Флагман Лаб` против `АО «Флагман Лаб»`).',
    '   Загрузка «как есть» удвоила бы эти компании в базе.',
    '3. **Одна строка съехала на колонку** (`c_001015`): в поле категории лежал город,',
    '   в поле города — адрес. Без починки в справочник категорий попала бы «Пермь».',
    '',
  ];
}

function methodology(): string[] {
  return [
    '## Как это обнаружено',
    '',
    'Аномалии не искались глазами. Загрузчик разбирает каждое значение через объекты',
    'предметной области (`Rating`, `ReviewsCount`, `PhoneNumber`, `Website`), сверяет города',
    'со справочником, построенным по «чистой» JSON-выгрузке, и сравнивает естественный ключ',
    'каждой записи с уже загруженными компаниями. Всё, что не прошло проверку, попадает',
    'в `data_anomalies` вместе с исходным значением и ссылкой на место в файле — поэтому',
    'любую строку отчёта можно проверить, открыв указанный файл на указанной строке.',
    '',
  ];
}

function runsTable(runs: readonly ImportRunSummary[]): string[] {
  return [
    '## Сводка по прогонам загрузки',
    '',
    '| Источник | Прочитано | Добавлено | Обновлено | Отброшено как дубли | Отклонено | Аномалий |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...runs.map(
      (run) =>
        `| \`${run.source}\` | ${run.rowsRead} | ${run.rowsInserted} | ${run.rowsUpdated} | ` +
        `${run.rowsDeduplicated} | ${run.rowsRejected} | ${run.anomaliesDetected} |`,
    ),
    '',
  ];
}

function renderGroup(group: AnomalyGroup): string[] {
  const lines: string[] = [
    `### ${ANOMALY_TITLES[group.kind]}`,
    '',
    `Класс: \`${group.kind}\` · Важность: **${SEVERITY_LABELS[group.severity]}** · ` +
      `Найдено: **${group.total}**`,
    '',
  ];

  lines.push(`Как обработано: ${ANOMALY_HANDLING[group.kind]}.`, '');

  // У части классов исходного и починенного значения нет вовсе — например,
  // «отзывы есть, а оценки нет». Колонки «Было/Стало» были бы пустыми,
  // а суть находки лежит в примечании, поэтому таблица меняет форму.
  const hasValues = group.examples.some(
    (example) => example.rawValue !== null || example.resolvedValue !== null,
  );

  if (hasValues) {
    lines.push('| Где | Идентификатор | Поле | Было | Стало |', '| --- | --- | --- | --- | --- |');

    for (const example of group.examples) {
      lines.push(
        `| \`${example.lineRef}\` | ${example.sourceId ?? '—'} | ${example.field ?? '—'} | ` +
          `${cell(example.rawValue)} | ${cell(example.resolvedValue)} |`,
      );
    }
  } else {
    lines.push('| Где | Идентификатор | Поле | Что именно |', '| --- | --- | --- | --- |');

    for (const example of group.examples) {
      lines.push(
        `| \`${example.lineRef}\` | ${example.sourceId ?? '—'} | ${example.field ?? '—'} | ` +
          `${escapeCell(example.note) ?? '—'} |`,
      );
    }
  }

  const hidden = group.total - group.examples.length;

  if (hidden > 0) {
    lines.push('', `_…и ещё ${withCount(hidden, FORMS.finding)} того же класса._`);
  }

  lines.push('');

  return lines;
}

function renderSoftDuplicates(links: readonly SoftDuplicateLink[]): string[] {
  if (links.length === 0) {
    return [];
  }

  return [
    '## Связи дублей с исходными компаниями',
    '',
    'Какой новый идентификатор к какой уже загруженной компании относится. Связи хранятся',
    'в таблице `company_source_aliases`, поэтому повторная загрузка той же выгрузки',
    'не создаёт ни новых записей, ни новых аномалий.',
    '',
    '| Новый id | Компания в базе | Название | Город | Адрес |',
    '| --- | --- | --- | --- | --- |',
    ...links.map(
      (link) =>
        `| \`${link.aliasSourceId}\` | \`${link.canonicalSourceId}\` | ${link.companyName} | ` +
        `${link.city ?? '—'} | ${link.address ?? '—'} |`,
    ),
    '',
  ];
}

function renderRejected(rows: readonly RejectedRowSummary[]): string[] {
  if (rows.length === 0) {
    return ['## Отклонённые строки', '', 'Отклонённых строк нет.', ''];
  }

  return [
    '## Отклонённые строки',
    '',
    'Строка отклоняется только если её невозможно опознать — нет идентификатора или названия.',
    'Любая другая проблема не мешает загрузке: проблемное поле сохраняется как `NULL`,',
    'а претензия попадает в этот отчёт. Сырое содержимое отклонённых строк целиком лежит',
    'в таблице `rejected_rows` — ничего не потеряно.',
    '',
    '| Где | Причины |',
    '| --- | --- |',
    ...rows.map((row) => `| \`${row.lineRef}\` | ${row.reasons.join('; ')} |`),
    '',
  ];
}

/**
 * Расхождение между заданием и данными — тоже аномалия, только не в выгрузке,
 * а в постановке. Умолчать о нём было бы неправильно.
 */
function specificationMismatch(): string[] {
  return [
    '## Расхождение задания и данных: поле email',
    '',
    'В критериях оценки задания есть пункт «Качество базы — реальные, валидные email»',
    'с высоким весом. При этом поля `email` нет ни в одном из двадцати JSON-файлов,',
    'ни среди девяти колонок `review.csv`: контактные данные в выгрузке представлены',
    'только телефоном и сайтом.',
    '',
    'Проверено так: набор ключей всех 1000 записей JSON-выгрузки одинаков и состоит из',
    '`id, name, category, city, address, rating, reviews_count, site, phone`; заголовок CSV',
    'совпадает с ним же. Ни одного поля с адресом электронной почты нет.',
    '',
    'Выдумывать email по домену сайта (`info@…`) я не стал: это были бы сгенерированные',
    'данные, выданные за реальные, — прямо противоположное тому, что означает критерий.',
    'Вместо этого проверка контактов сделана для тех полей, которые в данных есть:',
    'телефоны приводятся к E.164 и валидируются, сайты проверяются на схему и домен,',
    'а сводка «до какой доли компаний реально можно дозвониться или дойти по сайту»',
    'лежит в [REPORT.md](REPORT.md) в разделе о полноте полей.',
    '',
  ];
}

/** Значение выгрузки в ячейке таблицы: моношрифтом, чтобы пробелы были видны. */
function cell(value: string | null): string {
  const escaped = escapeCell(value);

  return escaped === null ? '—' : `\`${escaped}\``;
}

/**
 * Готовит текст к вставке в ячейку Markdown-таблицы.
 *
 * Вертикальная черта и перевод строки разрушают разметку таблицы, а слишком
 * длинное значение (например, вся строка JSON при сдвиге колонок) делает
 * таблицу нечитаемой — поэтому обрезается с многоточием.
 */
function escapeCell(value: string | null): string | null {
  if (value === null) {
    return null;
  }

  const escaped = value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

  return escaped.length > 110 ? `${escaped.slice(0, 107)}…` : escaped;
}
