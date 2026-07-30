import { AnomalyKind } from '../../domain/anomaly/Anomaly';
import type { NormalizedCompany } from '../../domain/company/Company';
import type {
  CompanyRepository,
  ImportRunTotals,
  RejectedRow,
} from '../../domain/ports/CompanyRepository';
import type { CompanySource } from '../../domain/ports/CompanySource';
import type { Logger } from '../../domain/ports/Logger';

import { AnomalyCollector } from './AnomalyCollector';
import { type BatchDuplicate, DeduplicationService } from './DeduplicationService';
import type { ImportReport } from './ImportReport';
import { CompanyNormalizer } from './normalization/CompanyNormalizer';

/** Через сколько строк сбрасывать накопленные аномалии и отказы в базу. */
const FLUSH_EVERY_ROWS = 200;

export interface ImportCompaniesDeps {
  readonly repository: CompanyRepository;
  readonly logger: Logger;
  /** Справочник городов для канонизации — берётся из «чистой» части выгрузки. */
  readonly knownCities: readonly string[];
  readonly knownCategories: readonly string[];
}

/**
 * Загрузка компаний из произвольного источника.
 *
 * Use-case зависит только от портов `CompanySource` и `CompanyRepository`,
 * поэтому загрузка JSON-страниц и загрузка CSV — это один и тот же код
 * с разными адаптерами, а не два параллельно живущих скрипта. Ни SQL,
 * ни знания о форматах файлов здесь нет.
 *
 * Строки обрабатываются потоком, аномалии пишутся порциями: потребление
 * памяти не зависит от размера выгрузки.
 */
export class ImportCompaniesUseCase {
  private readonly repository: CompanyRepository;
  private readonly logger: Logger;
  private readonly knownCities: readonly string[];
  private readonly knownCategories: readonly string[];

  constructor(deps: ImportCompaniesDeps) {
    this.repository = deps.repository;
    this.logger = deps.logger;
    this.knownCities = deps.knownCities;
    this.knownCategories = deps.knownCategories;
  }

  async execute(source: CompanySource): Promise<ImportReport> {
    const startedAt = Date.now();
    const runId = await this.repository.startImportRun(source.source);

    this.logger.info(`Загрузка из ${source.description}`);

    const normalizer = new CompanyNormalizer({
      knownCities: this.knownCities,
      knownCategories: this.knownCategories,
      source: source.source,
    });
    const anomalies = new AnomalyCollector();
    const deduplication = new DeduplicationService();

    let rowsRead = 0;
    let rowsInserted = 0;
    let rowsUpdated = 0;
    let rowsDeduplicated = 0;
    let rowsRejected = 0;
    let rejectedBuffer: RejectedRow[] = [];

    const flush = async (): Promise<void> => {
      if (anomalies.pendingCount > 0) {
        await this.repository.saveAnomalies(runId, anomalies.drain());
      }

      if (rejectedBuffer.length > 0) {
        await this.repository.saveRejectedRows(runId, rejectedBuffer);
        rejectedBuffer = [];
      }
    };

    const totals = (): ImportRunTotals => ({
      rowsRead,
      rowsInserted,
      rowsUpdated,
      rowsDeduplicated,
      rowsRejected,
      anomaliesDetected: anomalies.totalCount,
    });

    try {
      for await (const row of source.rows()) {
        rowsRead += 1;

        const outcome = normalizer.normalize(row, anomalies);

        if (!outcome.ok) {
          rowsRejected += 1;
          rejectedBuffer.push({ lineRef: row.lineRef, raw: row.values, reasons: outcome.reasons });
        } else {
          const duplicateInBatch = deduplication.register(row, outcome.company);

          if (duplicateInBatch !== null) {
            rowsDeduplicated += 1;
            this.recordBatchDuplicate(anomalies, row.lineRef, outcome.company, duplicateInBatch);
          } else {
            const persisted = await this.repository.save(outcome.company);

            switch (persisted.kind) {
              case 'inserted':
                rowsInserted += 1;
                break;
              case 'updated':
                rowsUpdated += 1;
                break;
              case 'linked-as-duplicate':
                rowsDeduplicated += 1;
                this.recordSoftDuplicate(
                  anomalies,
                  row.lineRef,
                  outcome.company,
                  persisted.existingSourceId,
                );
                break;
            }
          }
        }

        if (rowsRead % FLUSH_EVERY_ROWS === 0) {
          await flush();
        }
      }

      await flush();
      await this.repository.finishImportRun(runId, totals(), 'succeeded');

      return {
        runId,
        source: source.source,
        sourceDescription: source.description,
        rowsRead,
        rowsInserted,
        rowsUpdated,
        rowsDeduplicated,
        rowsRejected,
        anomaliesByKind: anomalies.countByKind,
        durationMs: Date.now() - startedAt,
        companiesTotal: await this.repository.countCompanies(),
      };
    } catch (error) {
      // Прогон помечается провалившимся прежде, чем ошибка уйдёт наверх:
      // иначе в import_runs навсегда останется статус «running».
      await this.repository.finishImportRun(runId, totals(), 'failed');

      throw error;
    }
  }

  private recordBatchDuplicate(
    anomalies: AnomalyCollector,
    lineRef: string,
    company: NormalizedCompany,
    duplicate: BatchDuplicate,
  ): void {
    const isExactRow = duplicate.kind === 'exact-row';

    anomalies.add({
      kind: isExactRow ? AnomalyKind.ExactDuplicateInSource : AnomalyKind.DuplicateSourceId,
      severity: isExactRow ? 'warning' : 'critical',
      lineRef,
      sourceId: company.sourceId,
      resolvedValue: duplicate.firstSeenAt,
      note: isExactRow
        ? `строка полностью повторяет ${duplicate.firstSeenAt}; повтор отброшен`
        : `идентификатор уже встречался в ${duplicate.firstSeenAt}, но с другим содержимым; ` +
          'строка отброшена — источник противоречит сам себе',
    });
  }

  private recordSoftDuplicate(
    anomalies: AnomalyCollector,
    lineRef: string,
    company: NormalizedCompany,
    existingSourceId: string,
  ): void {
    anomalies.add({
      kind: AnomalyKind.SoftDuplicate,
      severity: 'critical',
      lineRef,
      sourceId: company.sourceId,
      rawValue: company.name,
      resolvedValue: existingSourceId,
      note:
        `компания уже есть в базе под идентификатором ${existingSourceId}: совпали название, ` +
        'город и адрес после нормализации. Новая запись не создана, идентификатор связан ' +
        'с существующей компанией',
    });
  }
}
