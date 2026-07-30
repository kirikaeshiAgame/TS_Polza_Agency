import { stringifyUnknown } from '../../../domain/shared/text';

/** Поля компании в том порядке, в котором они идут в CSV и в JSON. */
export const COMPANY_FIELDS = [
  'id',
  'name',
  'category',
  'city',
  'address',
  'rating',
  'reviews_count',
  'site',
  'phone',
] as const;

export type CompanyField = (typeof COMPANY_FIELDS)[number];

export interface ShiftRepairResult {
  readonly repaired: boolean;
  readonly values: Readonly<Record<string, unknown>>;
  readonly note?: string;
}

const ADDRESS_PATTERN =
  /^\s*(ул\.?|улица|пр-?кт\.?|проспект|пер\.?|переулок|бул\.?|бульвар|ш\.?|шоссе|наб\.?|набережная|пл\.?|площадь|д\.?\s*\d)/iu;

/**
 * Восстановление строк, в которых значения съехали на одну колонку.
 *
 * В `review.csv` есть строка `c_001015`: категория содержит «Пермь»,
 * город — «ул. Советская, д. 89, офис 43», адрес пуст. Дальше по строке
 * рейтинг и число отзывов тоже сдвинуты. Такую запись нельзя ни загрузить
 * как есть (в справочник категорий попадёт город), ни отбросить целиком —
 * данные в ней настоящие, испорчено только выравнивание.
 *
 * Починка выполняется только при однозначных признаках:
 *   • в поле города лежит то, что выглядит как адрес;
 *   • в поле категории лежит известный город;
 *   • поле адреса пусто.
 * Все три условия вместе исключают случайное срабатывание.
 */
export class ColumnShiftRepair {
  private readonly knownCitiesLower: ReadonlySet<string>;
  private readonly knownCategoriesLower: ReadonlySet<string>;

  constructor(knownCities: readonly string[], knownCategories: readonly string[]) {
    this.knownCitiesLower = new Set(knownCities.map((city) => city.toLowerCase()));
    this.knownCategoriesLower = new Set(knownCategories.map((category) => category.toLowerCase()));
  }

  repair(values: Readonly<Record<string, unknown>>): ShiftRepairResult {
    const category = asTrimmedString(values['category']);
    const city = asTrimmedString(values['city']);
    const address = asTrimmedString(values['address']);

    const categoryLooksLikeCity =
      category !== '' &&
      this.knownCitiesLower.has(category.toLowerCase()) &&
      !this.knownCategoriesLower.has(category.toLowerCase());
    const cityLooksLikeAddress = city !== '' && ADDRESS_PATTERN.test(city);

    if (!categoryLooksLikeCity || !cityLooksLikeAddress || address !== '') {
      return { repaired: false, values };
    }

    // Колонки сдвинуты вправо начиная с `category`: подтягиваем всё обратно.
    // `category` восстановить нечем — исходное значение потеряно при выгрузке.
    const shifted: Record<string, unknown> = { ...values };

    shifted['category'] = null;
    shifted['city'] = category;
    shifted['address'] = city;

    return {
      repaired: true,
      values: shifted,
      note:
        'значения полей были сдвинуты на одну колонку: категория содержала город, ' +
        'город — адрес; исходная категория в выгрузке отсутствует',
    };
  }
}

function asTrimmedString(value: unknown): string {
  return stringifyUnknown(value).trim();
}
