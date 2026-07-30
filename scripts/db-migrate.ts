/**
 * Применяет миграции из db/migrations к базе из DATABASE_URL.
 *
 * Запуск: npm run db:migrate
 */
import { resolve } from 'node:path';

import { createAppContext } from '../src/infrastructure/composition';
import { Migrator } from '../src/infrastructure/db/Migrator';

import { runScript } from './support/runScript';

await runScript('Миграции', async () => {
  const context = createAppContext();
  const migrator = new Migrator(
    context.pool,
    resolve(process.cwd(), 'db', 'migrations'),
    context.logger,
  );

  const applied = await migrator.migrate();

  context.logger.info(
    applied.length === 0 ? 'Схема уже актуальна' : `Применено миграций: ${applied.length}`,
  );
});
