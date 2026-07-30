/**
 * Результат разбора значения: либо значение, либо причина отказа.
 *
 * Исключения здесь не подходят: при загрузке выгрузки «плохое значение» —
 * это норма, а не исключительная ситуация, и обрабатывать её надо потоком
 * управления, а не try/catch на каждое поле. Тип заставляет вызывающий код
 * явно решить, что делать с отказом.
 */
export type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string };

export function ok<T>(value: T): ParseResult<T> {
  return { ok: true, value };
}

export function fail<T>(reason: string): ParseResult<T> {
  return { ok: false, reason };
}
