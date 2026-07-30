import { ANOMALY_TITLES, type AnomalyKind } from '../../domain/anomaly/Anomaly';
import type { DataSource } from '../../domain/company/Company';

export interface ImportReport {
  readonly runId: number;
  readonly source: DataSource;
  readonly sourceDescription: string;
  readonly rowsRead: number;
  readonly rowsInserted: number;
  readonly rowsUpdated: number;
  /** Повторы внутри источника плюс дубли уже загруженных компаний. */
  readonly rowsDeduplicated: number;
  readonly rowsRejected: number;
  readonly anomaliesByKind: ReadonlyMap<AnomalyKind, number>;
  readonly durationMs: number;
  readonly companiesTotal: number;
}

/** Человекочитаемая сводка для вывода в терминал после загрузки. */
export function formatImportReport(report: ImportReport): string {
  const lines: string[] = [
    '',
    `Источник:              ${report.sourceDescription}`,
    `Прочитано строк:       ${report.rowsRead}`,
    `Добавлено компаний:    ${report.rowsInserted}`,
    `Обновлено компаний:    ${report.rowsUpdated}`,
    `Отброшено как дубли:   ${report.rowsDeduplicated}`,
    `Отклонено строк:       ${report.rowsRejected}`,
    `Всего в базе:          ${report.companiesTotal}`,
    `Время:                 ${(report.durationMs / 1000).toFixed(2)} с`,
  ];

  if (report.anomaliesByKind.size > 0) {
    const total = [...report.anomaliesByKind.values()].reduce((sum, count) => sum + count, 0);

    lines.push('', `Аномалии (${total}), подробности в ANOMALIES.md:`);

    const sorted = [...report.anomaliesByKind.entries()].sort(([, a], [, b]) => b - a);

    for (const [kind, count] of sorted) {
      lines.push(`  ${String(count).padStart(4)}  ${ANOMALY_TITLES[kind]}`);
    }
  } else {
    lines.push('', 'Аномалий не обнаружено.');
  }

  return lines.join('\n');
}
