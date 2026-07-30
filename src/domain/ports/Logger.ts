/**
 * Порт логирования.
 *
 * Use-case-и не должны знать про console: в тестах нужен молчащий логгер,
 * в CLI — человекочитаемый вывод, в вебе логи ушли бы в наблюдаемость.
 */
export interface Logger {
  debug(message: string, context?: Record<string, unknown>): void;
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}
