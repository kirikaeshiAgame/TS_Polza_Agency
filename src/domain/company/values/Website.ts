import { fail, ok, type ParseResult } from '../../shared/Result';

import { isAbsenceMarker } from './absence';

/**
 * Опечатки в названии схемы, которые встречаются в выгрузке и однозначно
 * восстанавливаются. Ключ — только имя схемы, без `://`: сравнивать по префиксу
 * целиком нельзя, потому что `https:/` является префиксом корректного
 * `https://`, и любой валидный адрес считался бы «починенным».
 */
const SCHEME_TYPOS: ReadonlyMap<string, string> = new Map([
  ['htp', 'http'],
  ['htpp', 'http'],
  ['htttp', 'http'],
  ['hhttp', 'http'],
  ['htps', 'https'],
  ['htpps', 'https'],
  ['htttps', 'https'],
  ['hhttps', 'https'],
  // Схема названа верно, но слэшей не два — тоже опечатка: `http:/example.ru`.
  ['http', 'http'],
  ['https', 'https'],
]);

/** Начало корректного адреса: такие значения править не нужно. */
const VALID_SCHEME_PREFIX = /^https?:\/\//i;

/** Схема и разделитель в начале строки: `htp://`, `https:/`, `http:`. */
const SCHEME_PREFIX = /^([a-z]+):\/*/i;

export interface WebsiteParse {
  /** Каноническая ссылка, если значение удалось привести к валидному URL. */
  readonly website: Website | null;
  /** Схема была починена — стоит записать в журнал аномалий. */
  readonly repairedFrom?: string;
}

/**
 * Адрес сайта компании.
 *
 * Различает три состояния, которые нельзя смешивать:
 *   • сайта нет (пусто, «нет сайта») — это не ошибка;
 *   • сайт есть и валиден;
 *   • в поле лежит мусор (`https://` без домена) — значение непусто,
 *     но сайтом не является, и в статистику «доля компаний с сайтом»
 *     попадать не должно.
 */
export class Website {
  private constructor(
    readonly url: string,
    readonly host: string,
  ) {}

  static parse(raw: unknown): ParseResult<WebsiteParse> {
    if (raw === null || raw === undefined) {
      return ok({ website: null });
    }

    if (typeof raw !== 'string') {
      return fail(`сайт имеет неожидаемый тип ${typeof raw}`);
    }

    const trimmed = raw.trim();

    if (trimmed === '' || isAbsenceMarker(trimmed)) {
      return ok({ website: null });
    }

    const { candidate, repairedFrom } = Website.repairScheme(trimmed);
    const parsed = Website.toUrl(candidate);

    if (parsed === null) {
      return fail(`«${raw}» не является корректным адресом сайта`);
    }

    const website = new Website(parsed.toString().replace(/\/$/, ''), parsed.hostname);

    return ok(repairedFrom === undefined ? { website } : { website, repairedFrom });
  }

  private static repairScheme(value: string): { candidate: string; repairedFrom?: string } {
    if (VALID_SCHEME_PREFIX.test(value)) {
      return { candidate: value };
    }

    const match = SCHEME_PREFIX.exec(value);
    const scheme = match?.[1]?.toLowerCase();

    if (match === null || scheme === undefined) {
      return { candidate: value };
    }

    const correct = SCHEME_TYPOS.get(scheme);

    if (correct === undefined) {
      return { candidate: value };
    }

    return { candidate: `${correct}://${value.slice(match[0].length)}`, repairedFrom: value };
  }

  private static toUrl(value: string): URL | null {
    let url: URL;

    try {
      url = new URL(value);
    } catch {
      return null;
    }

    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }

    // `https://` разбирается в URL без ошибки, но домена в нём нет.
    // Проверяем точку и минимальную длину TLD — иначе `http://localhost`
    // и `https://.` прошли бы как валидные адреса компании.
    if (!/^[a-z0-9а-я]([a-z0-9а-я-]*[a-z0-9а-я])?(\.[a-z0-9а-я-]+)+$/i.test(url.hostname)) {
      return null;
    }

    return url;
  }

  toString(): string {
    return this.url;
  }
}
