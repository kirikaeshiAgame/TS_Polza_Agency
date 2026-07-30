import { closePool } from '../../src/infrastructure/db/pool';

/**
 * Обёртка вокруг тела CLI-скрипта.
 *
 * Нужна ровно для трёх вещей, которые иначе пришлось бы повторять в каждом
 * скрипте: понятное сообщение вместо стека при падении, ненулевой код возврата
 * (чтобы `npm run setup` останавливался на первой ошибке, а не шёл дальше
 * с пустой базой) и гарантированное закрытие пула соединений — без этого
 * процесс висит вместо завершения.
 */
export async function runScript(title: string, body: () => Promise<void>): Promise<void> {
  try {
    await body();
  } catch (error) {
    console.error(`\n${title}: не выполнено.`);
    console.error(error instanceof Error ? error.message : String(error));

    if (error instanceof Error && error.cause !== undefined) {
      console.error('Причина:', error.cause);
    }

    process.exitCode = 1;
  } finally {
    await closePool();
  }
}
