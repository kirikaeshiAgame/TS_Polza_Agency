import type { Logger } from '../../domain/ports/Logger';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_ORDER: Readonly<Record<LogLevel, number>> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const LEVEL_LABELS: Readonly<Record<LogLevel, string>> = {
  debug: 'отладка',
  info: '',
  warn: 'внимание',
  error: 'ошибка',
};

/**
 * Логгер для CLI-скриптов: человекочитаемый вывод без служебного шума.
 *
 * Предупреждения и ошибки уходят в stderr, всё остальное — в stdout,
 * чтобы вывод скрипта можно было перенаправить в файл, не потеряв
 * сообщения о проблемах.
 */
export class ConsoleLogger implements Logger {
  constructor(private readonly minLevel: LogLevel = 'info') {}

  debug(message: string, context?: Record<string, unknown>): void {
    this.write('debug', message, context);
  }

  info(message: string, context?: Record<string, unknown>): void {
    this.write('info', message, context);
  }

  warn(message: string, context?: Record<string, unknown>): void {
    this.write('warn', message, context);
  }

  error(message: string, context?: Record<string, unknown>): void {
    this.write('error', message, context);
  }

  private write(level: LogLevel, message: string, context?: Record<string, unknown>): void {
    if (LEVEL_ORDER[level] < LEVEL_ORDER[this.minLevel]) {
      return;
    }

    const label = LEVEL_LABELS[level];
    const prefix = label === '' ? '' : `[${label}] `;
    const suffix =
      context === undefined || Object.keys(context).length === 0
        ? ''
        : ` ${JSON.stringify(context)}`;

    const line = `${prefix}${message}${suffix}`;

    if (level === 'warn' || level === 'error') {
      console.error(line);
    } else {
      console.log(line);
    }
  }
}

/** Логгер, который ничего не пишет — для тестов. */
export class SilentLogger implements Logger {
  debug(): void {
    /* пусто по назначению */
  }

  info(): void {
    /* пусто по назначению */
  }

  warn(): void {
    /* пусто по назначению */
  }

  error(): void {
    /* пусто по назначению */
  }
}
