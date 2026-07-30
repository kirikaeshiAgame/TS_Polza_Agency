/**
 * Естественный ключ компании.
 *
 * Зачем он нужен, если есть `source_id`: одна и та же компания приезжает
 * из разных выгрузок под разными идентификаторами. В `review.csv` шесть строк
 * с новыми id (`c_900006`…`c_900011`) описывают компании, которые уже есть
 * в базе, — отличается только оформление названия: `АО Флагман Лаб`
 * против `АО «Флагман Лаб»`. Дедупликация по id их не видит.
 *
 * Ключ строится из того, что у компании не меняется между выгрузками:
 * названия, города и адреса — после агрессивной нормализации написания.
 */
export class DedupKey {
  private constructor(readonly value: string) {}

  static build(parts: {
    readonly name: string;
    readonly city: string | null;
    readonly address: string | null;
  }): DedupKey {
    const name = DedupKey.normalizeName(parts.name);
    const city = DedupKey.normalizeGeneric(parts.city ?? '');
    const address = DedupKey.normalizeAddress(parts.address ?? '');

    return new DedupKey(`${name}|${city}|${address}`);
  }

  /**
   * Из названия убирается всё, что различается между выгрузками и не несёт
   * смысла для идентификации: организационно-правовая форма, кавычки любого
   * вида, регистр, «ё» против «е».
   */
  private static normalizeName(name: string): string {
    return DedupKey.normalizeGeneric(name)
      .replace(/^(ооо|оао|зао|пао|ао|ип|нао|чоу|ано)\s+/u, '')
      .trim();
  }

  /**
   * Адрес приводится к «улица + номер дома»: номер офиса у одной и той же
   * компании в разных выгрузках то есть, то нет, и различать записи по нему
   * нельзя. Родовые слова («ул.», «улица») тоже отбрасываются.
   */
  private static normalizeAddress(address: string): string {
    return DedupKey.normalizeGeneric(address)
      .replace(/,?\s*(офис|оф\.?|кв\.?|квартира|помещение|пом\.?)\s*\d+.*$/u, '')
      .replace(
        /\b(ул|улица|пр|просп|проспект|пер|переулок|бул|бульвар|ш|шоссе|наб|набережная|д|дом)\b\.?\s*/gu,
        '',
      )
      .replace(/[.,]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private static normalizeGeneric(value: string): string {
    return value
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[«»"'`”“„]/g, '')
      .replace(/\u00A0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  equals(other: DedupKey): boolean {
    return this.value === other.value;
  }

  toString(): string {
    return this.value;
  }
}
