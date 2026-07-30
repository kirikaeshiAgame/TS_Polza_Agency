/**
 * Классы аномалий, встречающихся в выгрузках.
 *
 * Перечисление закрытое намеренно: новый вид странности в данных должен
 * приводить к осознанному добавлению класса и строки в ANOMALIES.md,
 * а не тонуть в свободном тексте примечания.
 */
export const AnomalyKind = {
  /** Строка повторяется в источнике байт в байт. */
  ExactDuplicateInSource: 'exact_duplicate_in_source',
  /** Один и тот же source_id встречается в источнике дважды. */
  DuplicateSourceId: 'duplicate_source_id',
  /** Компания уже есть в базе, но приехала под новым source_id. */
  SoftDuplicate: 'soft_duplicate',
  /** Текст испорчен перекодировкой (UTF-8 прочитан как cp1251). */
  Mojibake: 'mojibake',
  /** Значения полей съехали на одну колонку. */
  ColumnShift: 'column_shift',
  /** Название города приведено к каноническому. */
  CityCanonicalized: 'city_canonicalized',
  /** Название города не удалось сопоставить со справочником. */
  UnknownCity: 'unknown_city',
  /** Значение поля не удалось разобрать — записан null. */
  InvalidFieldValue: 'invalid_field_value',
  /** Значение поля восстановлено из очевидной опечатки. */
  RepairedFieldValue: 'repaired_field_value',
  /** Пустота записана нестандартным маркером («N/A» вместо пустой ячейки). */
  NonStandardNullMarker: 'non_standard_null_marker',
  /** В значении лишние пробелы: по краям, двойные или неразрывные. */
  WhitespacePadding: 'whitespace_padding',
  /** Обязательное поле пустое. */
  MissingRequiredField: 'missing_required_field',
  /** Логическое противоречие между полями. */
  LogicalInconsistency: 'logical_inconsistency',
  /** Строка полностью пустая. */
  EmptyRow: 'empty_row',
} as const;

export type AnomalyKind = (typeof AnomalyKind)[keyof typeof AnomalyKind];

/**
 * Насколько находка серьёзна:
 *   • info — данные починены без потерь (`4,5` → `4.5`);
 *   • warning — значение потеряно, запись загружена (`«много»` → null);
 *   • critical — запись не загружена или база могла быть испорчена
 *     (мягкий дубль, съехавшие колонки).
 */
export type AnomalySeverity = 'info' | 'warning' | 'critical';

export interface Anomaly {
  readonly kind: AnomalyKind;
  readonly severity: AnomalySeverity;
  readonly lineRef: string;
  readonly sourceId: string | null;
  readonly field: string | null;
  readonly rawValue: string | null;
  readonly resolvedValue: string | null;
  readonly note: string | null;
}

/**
 * Что загрузчик делает с каждым классом находок.
 *
 * Описание живёт здесь, а не в тексте отчёта: политика обработки — это свойство
 * загрузчика, и если она изменится, поменять надо будет ровно одно место.
 */
export const ANOMALY_HANDLING: Readonly<Record<AnomalyKind, string>> = {
  [AnomalyKind.ExactDuplicateInSource]:
    'повтор отброшен, загружена первая из одинаковых строк (ссылка на неё — в колонке «Стало»)',
  [AnomalyKind.DuplicateSourceId]:
    'строка отброшена: тот же идентификатор с другим содержимым означает, ' +
    'что источник противоречит сам себе, и выбирать за него мы не вправе',
  [AnomalyKind.SoftDuplicate]:
    'новая запись не создана; идентификатор связан с уже загруженной компанией ' +
    'через таблицу company_source_aliases',
  [AnomalyKind.Mojibake]: 'текст восстановлен обратной перекодировкой cp1251 → UTF-8',
  [AnomalyKind.ColumnShift]:
    'значения возвращены в свои колонки; поле, значение которого потеряно ' +
    'при выгрузке, записано как NULL',
  [AnomalyKind.CityCanonicalized]: 'название заменено на справочное',
  [AnomalyKind.UnknownCity]:
    'значение сохранено как есть — выдумывать город за поставщика данных нельзя',
  [AnomalyKind.InvalidFieldValue]:
    'поле записано как NULL, компания загружена; для телефона сырое значение ' +
    'сохранено в колонке phone_raw',
  [AnomalyKind.RepairedFieldValue]: 'значение исправлено без потери данных',
  [AnomalyKind.NonStandardNullMarker]: 'прочитано как NULL',
  [AnomalyKind.WhitespacePadding]: 'лишние пробелы обрезаны',
  [AnomalyKind.MissingRequiredField]:
    'без идентификатора или названия строка отклонена; без города или категории — ' +
    'загружена, но не попадает в соответствующие разрезы',
  [AnomalyKind.LogicalInconsistency]:
    'данные загружены как есть; расхождение учтено в аналитических запросах ' +
    '(явный фильтр rating IS NOT NULL)',
  [AnomalyKind.EmptyRow]: 'строка отклонена, сырое содержимое сохранено в rejected_rows',
};

/** Человекочитаемые названия классов — используются в ANOMALIES.md. */
export const ANOMALY_TITLES: Readonly<Record<AnomalyKind, string>> = {
  [AnomalyKind.ExactDuplicateInSource]: 'Полные дубликаты строк внутри источника',
  [AnomalyKind.DuplicateSourceId]: 'Повторяющийся идентификатор в источнике',
  [AnomalyKind.SoftDuplicate]: 'Дубль уже загруженной компании под новым идентификатором',
  [AnomalyKind.Mojibake]: 'Испорченная кодировка текста (mojibake)',
  [AnomalyKind.ColumnShift]: 'Сдвиг колонок в строке',
  [AnomalyKind.CityCanonicalized]: 'Название города приведено к справочному',
  [AnomalyKind.UnknownCity]: 'Город отсутствует в справочнике',
  [AnomalyKind.InvalidFieldValue]: 'Значение поля не разобрано',
  [AnomalyKind.RepairedFieldValue]: 'Значение поля восстановлено',
  [AnomalyKind.NonStandardNullMarker]: 'Пустота записана нестандартным маркером',
  [AnomalyKind.WhitespacePadding]: 'Лишние пробелы в значении',
  [AnomalyKind.MissingRequiredField]: 'Пустое обязательное поле',
  [AnomalyKind.LogicalInconsistency]: 'Логическое противоречие в данных',
  [AnomalyKind.EmptyRow]: 'Полностью пустая строка',
};
