import type { Anomaly, AnomalyKind, AnomalySeverity } from '../../domain/anomaly/Anomaly';

export interface AnomalyDraft {
  readonly kind: AnomalyKind;
  readonly severity: AnomalySeverity;
  readonly lineRef: string;
  readonly sourceId?: string | null;
  readonly field?: string | null;
  readonly rawValue?: string | null;
  readonly resolvedValue?: string | null;
  readonly note?: string | null;
}

/**
 * Накопитель находок за один прогон загрузки.
 *
 * Отдельный объект, а не поле use-case-а: нормализаторам нужно место, куда
 * писать претензии к данным, но отдавать им весь use-case незачем — им хватает
 * одного метода `add`.
 *
 * Итоговые счётчики живут здесь и не сбрасываются при `drain()`: буфер
 * опорожняется порциями в базу, а статистика прогона должна остаться цельной.
 */
export class AnomalyCollector {
  private pending: Anomaly[] = [];
  private readonly totalsByKind = new Map<AnomalyKind, number>();
  private total = 0;

  add(draft: AnomalyDraft): void {
    this.pending.push({
      kind: draft.kind,
      severity: draft.severity,
      lineRef: draft.lineRef,
      sourceId: draft.sourceId ?? null,
      field: draft.field ?? null,
      rawValue: draft.rawValue ?? null,
      resolvedValue: draft.resolvedValue ?? null,
      note: draft.note ?? null,
    });

    this.totalsByKind.set(draft.kind, (this.totalsByKind.get(draft.kind) ?? 0) + 1);
    this.total += 1;
  }

  /** Сколько находок зарегистрировано за прогон целиком. */
  get totalCount(): number {
    return this.total;
  }

  /** Разбивка по классам за прогон целиком — попадает в вывод CLI. */
  get countByKind(): ReadonlyMap<AnomalyKind, number> {
    return this.totalsByKind;
  }

  get pendingCount(): number {
    return this.pending.length;
  }

  /** Забирает незаписанные находки, оставляя счётчики нетронутыми. */
  drain(): readonly Anomaly[] {
    const batch = this.pending;
    this.pending = [];

    return batch;
  }
}
