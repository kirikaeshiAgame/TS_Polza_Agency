import { AnomalyKind } from '../../../domain/anomaly/Anomaly';
import type { DataSource, NormalizedCompany, RawCompanyRow } from '../../../domain/company/Company';
import { DedupKey } from '../../../domain/company/DedupKey';
import { isAbsenceMarker } from '../../../domain/company/values/absence';
import { PhoneNumber } from '../../../domain/company/values/PhoneNumber';
import { Rating } from '../../../domain/company/values/Rating';
import { ReviewsCount } from '../../../domain/company/values/ReviewsCount';
import { Website } from '../../../domain/company/values/Website';
import { FORMS, withCount } from '../../../domain/shared/pluralizeRu';
import { normalizedText, stringifyUnknown } from '../../../domain/shared/text';
import type { AnomalyCollector } from '../AnomalyCollector';

import { CityCanonicalizer } from './CityCanonicalizer';
import { ColumnShiftRepair } from './ColumnShiftRepair';
import { MojibakeFixer } from './MojibakeFixer';

/** Текстовые поля: их проверяем на порчу кодировки и лишние пробелы. */
const TEXT_FIELDS = ['name', 'category', 'city', 'address'] as const;

/** Поля со значениями, где встречаются текстовые обозначения пустоты. */
const VALUE_FIELDS = ['rating', 'reviews_count', 'site', 'phone'] as const;

export type NormalizationOutcome =
  | { readonly ok: true; readonly company: NormalizedCompany }
  | { readonly ok: false; readonly reasons: readonly string[] };

export interface CompanyNormalizerOptions {
  readonly knownCities: readonly string[];
  readonly knownCategories: readonly string[];
  readonly source: DataSource;
}

/**
 * Приведение сырой строки к записи, которую можно сохранить.
 *
 * Порядок шагов существенный: сначала лечится кодировка (иначе город
 * `РњРѕСЃРєРІР°` не сопоставится со справочником), затем выравниваются
 * колонки (иначе в поле города окажется адрес), и только потом разбираются
 * значения полей.
 *
 * Политика потерь: строка отбрасывается только если у неё нет идентичности —
 * пустой `id` или пустое название. Любая другая проблема означает «поле
 * загружается как NULL, а претензия уходит в журнал аномалий»: терять
 * компанию целиком из-за одного битого телефона неправильно.
 */
export class CompanyNormalizer {
  private readonly mojibakeFixer = new MojibakeFixer();
  private readonly cityCanonicalizer: CityCanonicalizer;
  private readonly columnShiftRepair: ColumnShiftRepair;
  private readonly source: DataSource;

  constructor(options: CompanyNormalizerOptions) {
    this.cityCanonicalizer = new CityCanonicalizer(options.knownCities);
    this.columnShiftRepair = new ColumnShiftRepair(options.knownCities, options.knownCategories);
    this.source = options.source;
  }

  normalize(row: RawCompanyRow, anomalies: AnomalyCollector): NormalizationOutcome {
    const { lineRef } = row;

    if (isEmptyRow(row.values)) {
      anomalies.add({
        kind: AnomalyKind.EmptyRow,
        severity: 'warning',
        lineRef,
        note: 'все поля строки пусты',
      });

      return { ok: false, reasons: ['строка полностью пустая'] };
    }

    const decoded = this.fixEncoding(row.values, lineRef, anomalies);
    const aligned = this.alignColumns(decoded, lineRef, anomalies);

    const sourceId = normalizedText(aligned['id']);
    const name = normalizedText(aligned['name']);

    if (sourceId === null || name === null) {
      const reasons: string[] = [];

      if (sourceId === null) {
        reasons.push('пустой идентификатор');
      }

      if (name === null) {
        reasons.push('пустое название');
      }

      anomalies.add({
        kind: AnomalyKind.MissingRequiredField,
        severity: 'critical',
        lineRef,
        sourceId,
        field: sourceId === null ? 'id' : 'name',
        note: 'без идентификатора и названия запись невозможно опознать — строка отклонена',
      });

      return { ok: false, reasons };
    }

    this.reportWhitespacePadding(aligned, lineRef, sourceId, anomalies);
    this.reportNonStandardNullMarkers(aligned, lineRef, sourceId, anomalies);

    const city = this.resolveCity(aligned['city'], lineRef, sourceId, anomalies);
    const category = normalizedText(aligned['category']);
    const address = normalizedText(aligned['address']);

    if (category === null) {
      anomalies.add({
        kind: AnomalyKind.MissingRequiredField,
        severity: 'warning',
        lineRef,
        sourceId,
        field: 'category',
        note: 'категория не указана — компания не попадёт в разрезы по категориям',
      });
    }

    const rating = this.resolveRating(aligned['rating'], lineRef, sourceId, anomalies);
    const reviewsCount = this.resolveReviewsCount(
      aligned['reviews_count'],
      lineRef,
      sourceId,
      anomalies,
    );
    const website = this.resolveWebsite(aligned['site'], lineRef, sourceId, anomalies);
    const phone = this.resolvePhone(aligned['phone'], lineRef, sourceId, anomalies);

    this.checkRatingConsistency(rating, reviewsCount, lineRef, sourceId, anomalies);

    return {
      ok: true,
      company: {
        sourceId,
        dedupKey: DedupKey.build({ name, city, address }).value,
        name,
        city,
        category,
        address,
        rating,
        reviewsCount: reviewsCount ?? 0,
        website: website.url,
        websiteIsValid: website.isValid,
        phoneE164: phone.e164,
        phoneRaw: phone.raw,
        phoneIsValid: phone.isValid,
        source: this.source,
      },
    };
  }

  private fixEncoding(
    values: Readonly<Record<string, unknown>>,
    lineRef: string,
    anomalies: AnomalyCollector,
  ): Record<string, unknown> {
    const result: Record<string, unknown> = { ...values };

    for (const field of TEXT_FIELDS) {
      const raw = values[field];

      if (typeof raw !== 'string') {
        continue;
      }

      const fixed = this.mojibakeFixer.fix(raw);

      if (fixed === null) {
        continue;
      }

      result[field] = fixed;

      anomalies.add({
        kind: AnomalyKind.Mojibake,
        severity: 'warning',
        lineRef,
        sourceId: normalizedText(values['id']),
        field,
        rawValue: raw,
        resolvedValue: fixed,
        note:
          'текст был записан в UTF-8, а прочитан как cp1251; ' +
          'восстановлен обратной перекодировкой',
      });
    }

    return result;
  }

  private alignColumns(
    values: Readonly<Record<string, unknown>>,
    lineRef: string,
    anomalies: AnomalyCollector,
  ): Readonly<Record<string, unknown>> {
    const result = this.columnShiftRepair.repair(values);

    if (!result.repaired) {
      return values;
    }

    anomalies.add({
      kind: AnomalyKind.ColumnShift,
      severity: 'critical',
      lineRef,
      sourceId: normalizedText(values['id']),
      rawValue: JSON.stringify(values),
      resolvedValue: JSON.stringify(result.values),
      note: result.note ?? null,
    });

    return result.values;
  }

  /**
   * Лишние пробелы обрезаются автоматически, но факт стоит записать.
   *
   * Иначе `Москва ` с хвостовым пробелом тихо превратится в `Москва`
   * и пропадёт из отчёта — а это ровно тот дефект выгрузки, из-за которого
   * в справочнике городов появляются близнецы. Молчаливая починка мешает
   * предъявить претензию поставщику данных.
   */
  private reportWhitespacePadding(
    values: Readonly<Record<string, unknown>>,
    lineRef: string,
    sourceId: string,
    anomalies: AnomalyCollector,
  ): void {
    for (const field of TEXT_FIELDS) {
      const raw = values[field];

      if (typeof raw !== 'string' || raw.trim() === '') {
        continue;
      }

      const cleaned = normalizedText(raw);

      if (cleaned === null || cleaned === raw) {
        continue;
      }

      anomalies.add({
        kind: AnomalyKind.WhitespacePadding,
        severity: 'info',
        lineRef,
        sourceId,
        field,
        rawValue: JSON.stringify(raw),
        resolvedValue: cleaned,
        note: 'лишние пробелы обрезаны; иначе значение попало бы в справочник как отдельное',
      });
    }
  }

  /**
   * Пустая ячейка — нормальный способ сказать «данных нет». `N/A` или `нет сайта`
   * означают то же самое, но записаны иначе: разбору это не мешает, а вот
   * в отчёте по качеству данных такой разнобой должен быть виден — по нему
   * понятно, что выгрузка собиралась несколькими инструментами.
   */
  private reportNonStandardNullMarkers(
    values: Readonly<Record<string, unknown>>,
    lineRef: string,
    sourceId: string,
    anomalies: AnomalyCollector,
  ): void {
    for (const field of VALUE_FIELDS) {
      const raw = values[field];

      if (typeof raw !== 'string' || raw.trim() === '' || !isAbsenceMarker(raw)) {
        continue;
      }

      anomalies.add({
        kind: AnomalyKind.NonStandardNullMarker,
        severity: 'info',
        lineRef,
        sourceId,
        field,
        rawValue: raw,
        note: 'пустое значение записано текстом вместо пустой ячейки; прочитано как NULL',
      });
    }
  }

  private resolveCity(
    raw: unknown,
    lineRef: string,
    sourceId: string,
    anomalies: AnomalyCollector,
  ): string | null {
    const value = normalizedText(raw);

    if (value === null) {
      anomalies.add({
        kind: AnomalyKind.MissingRequiredField,
        severity: 'warning',
        lineRef,
        sourceId,
        field: 'city',
        note: 'город не указан — компания не попадёт в разрезы по городам',
      });

      return null;
    }

    const match = this.cityCanonicalizer.match(value);

    if (match.kind === 'exact') {
      return match.city;
    }

    if (match.kind === 'unknown') {
      anomalies.add({
        kind: AnomalyKind.UnknownCity,
        severity: 'warning',
        lineRef,
        sourceId,
        field: 'city',
        rawValue: value,
        note: 'название не найдено в справочнике городов; значение сохранено как есть',
      });

      return match.city;
    }

    anomalies.add({
      kind: AnomalyKind.CityCanonicalized,
      severity: 'info',
      lineRef,
      sourceId,
      field: 'city',
      rawValue: value,
      resolvedValue: match.city,
      note:
        match.kind === 'fuzzy'
          ? `опечатка исправлена по справочнику (расстояние правки ${match.distance ?? 0})`
          : 'написание приведено к справочному',
    });

    return match.city;
  }

  private resolveRating(
    raw: unknown,
    lineRef: string,
    sourceId: string,
    anomalies: AnomalyCollector,
  ): number | null {
    const parsed = Rating.parse(raw);

    if (!parsed.ok) {
      anomalies.add({
        kind: AnomalyKind.InvalidFieldValue,
        severity: 'warning',
        lineRef,
        sourceId,
        field: 'rating',
        rawValue: stringifyUnknown(raw),
        note: `${parsed.reason}; сохранён NULL`,
      });

      return null;
    }

    if (parsed.value === null) {
      return null;
    }

    // «4,5» → 4.5 — починка без потерь, но зафиксировать её стоит:
    // это признак, что выгрузку правили в Excel с русской локалью.
    if (typeof raw === 'string' && raw.includes(',')) {
      anomalies.add({
        kind: AnomalyKind.RepairedFieldValue,
        severity: 'info',
        lineRef,
        sourceId,
        field: 'rating',
        rawValue: raw,
        resolvedValue: parsed.value.toString(),
        note: 'десятичная запятая заменена на точку',
      });
    }

    return parsed.value.value;
  }

  private resolveReviewsCount(
    raw: unknown,
    lineRef: string,
    sourceId: string,
    anomalies: AnomalyCollector,
  ): number | null {
    const parsed = ReviewsCount.parse(raw);

    if (!parsed.ok) {
      anomalies.add({
        kind: AnomalyKind.InvalidFieldValue,
        severity: 'warning',
        lineRef,
        sourceId,
        field: 'reviews_count',
        rawValue: stringifyUnknown(raw),
        note: `${parsed.reason}; сохранён 0`,
      });

      return null;
    }

    return parsed.value?.value ?? null;
  }

  private resolveWebsite(
    raw: unknown,
    lineRef: string,
    sourceId: string,
    anomalies: AnomalyCollector,
  ): { url: string | null; isValid: boolean } {
    const parsed = Website.parse(raw);

    if (!parsed.ok) {
      anomalies.add({
        kind: AnomalyKind.InvalidFieldValue,
        severity: 'warning',
        lineRef,
        sourceId,
        field: 'site',
        rawValue: stringifyUnknown(raw),
        note: `${parsed.reason}; сайт считается отсутствующим`,
      });

      // Значение непусто, но сайтом не является: в статистику «доля компаний
      // с сайтом» такая запись попадать не должна.
      return { url: null, isValid: false };
    }

    const { website, repairedFrom } = parsed.value;

    if (repairedFrom !== undefined && website !== null) {
      anomalies.add({
        kind: AnomalyKind.RepairedFieldValue,
        severity: 'info',
        lineRef,
        sourceId,
        field: 'site',
        rawValue: repairedFrom,
        resolvedValue: website.url,
        note: 'исправлена опечатка в схеме URL',
      });
    }

    return website === null ? { url: null, isValid: false } : { url: website.url, isValid: true };
  }

  private resolvePhone(
    raw: unknown,
    lineRef: string,
    sourceId: string,
    anomalies: AnomalyCollector,
  ): { e164: string | null; raw: string | null; isValid: boolean } {
    const parsed = PhoneNumber.parse(raw);

    if (!parsed.ok) {
      const rawText = stringifyUnknown(raw);

      anomalies.add({
        kind: AnomalyKind.InvalidFieldValue,
        severity: 'warning',
        lineRef,
        sourceId,
        field: 'phone',
        rawValue: rawText,
        note: `${parsed.reason}; сырое значение сохранено в phone_raw для ручного разбора`,
      });

      return { e164: null, raw: rawText, isValid: false };
    }

    if (parsed.value === null) {
      return { e164: null, raw: null, isValid: false };
    }

    return { e164: parsed.value.e164, raw: null, isValid: true };
  }

  /**
   * Отзывы есть, а оценки нет — это не поломка загрузчика, а расхождение
   * в источнике. Фиксируем как info: данные пригодны, но при расчёте среднего
   * рейтинга такие записи надо исключать явно (см. queries.sql).
   */
  private checkRatingConsistency(
    rating: number | null,
    reviewsCount: number | null,
    lineRef: string,
    sourceId: string,
    anomalies: AnomalyCollector,
  ): void {
    if (rating === null && reviewsCount !== null && reviewsCount > 0) {
      anomalies.add({
        kind: AnomalyKind.LogicalInconsistency,
        severity: 'info',
        lineRef,
        sourceId,
        field: 'rating',
        note: `${withCount(reviewsCount, FORMS.review)}, но оценки нет`,
      });

      return;
    }

    if (rating !== null && reviewsCount === 0) {
      anomalies.add({
        kind: AnomalyKind.LogicalInconsistency,
        severity: 'info',
        lineRef,
        sourceId,
        field: 'reviews_count',
        note: `оценка ${rating} при нулевом числе отзывов`,
      });
    }
  }
}

function isEmptyRow(values: Readonly<Record<string, unknown>>): boolean {
  return Object.values(values).every((value) => normalizedText(value) === null);
}
