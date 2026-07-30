import { z } from 'zod';

/**
 * Единственная точка чтения process.env в проекте.
 *
 * Смысл: приложение падает на старте с понятным сообщением, если конфигурация
 * неполная, а не через десять минут работы с `undefined` в строке подключения.
 * Все остальные модули получают уже провалидированный, типизированный объект.
 */
const envSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL обязателен — скопируйте .env.example в .env')
    .refine(
      (value) => value.startsWith('postgres://') || value.startsWith('postgresql://'),
      'DATABASE_URL должен начинаться с postgres:// или postgresql://',
    ),

  DATABASE_POOL_MAX: z.coerce.number().int().positive().max(100).default(10),

  DATA_PACK_DIR: z.string().min(1).default('./data_pack'),

  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

/**
 * Возвращает провалидированную конфигурацию. Результат кэшируется:
 * схема разбирается один раз за процесс.
 */
export function getEnv(): Env {
  if (cached) {
    return cached;
  }

  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  • ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');

    throw new Error(`Некорректная конфигурация окружения:\n${details}`);
  }

  cached = parsed.data;
  return cached;
}

/** Сбрасывает кэш — нужно только в тестах, которые подменяют process.env. */
export function resetEnvCache(): void {
  cached = undefined;
}
