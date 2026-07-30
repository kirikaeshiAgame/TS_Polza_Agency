/**
 * Выгружает текущую схему базы в db/schema.sql.
 *
 * Запуск: npm run db:schema
 *
 * Источник истины для схемы — миграции в db/migrations: только они применяются
 * к базе. Но задание требует `schema.sql` отдельным артефактом, и читать схему
 * удобнее одним файлом, чем восстанавливать её в голове по цепочке миграций.
 * Поэтому файл не пишется руками, а снимается с живой базы через pg_dump:
 * так он гарантированно совпадает с тем, что реально применено, и не может
 * устареть незаметно.
 */
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { createAppContext } from '../src/infrastructure/composition';

import { runScript } from './support/runScript';

const HEADER = `-- db/schema.sql — снимок текущей схемы базы.
--
-- Файл СГЕНЕРИРОВАН командой \`npm run db:schema\` (pg_dump --schema-only)
-- и не предназначен для правки руками: изменения схемы вносятся новой
-- миграцией в db/migrations, после чего этот снимок пересобирается.
--
-- Пояснения к решениям — в комментариях миграции db/migrations/001_init.sql
-- и в разделе «Схема базы» файла README.md.

`;

/**
 * Строки дампа, которые к схеме не относятся.
 *
 * `SET` и `set_config` — настройки сессии самого pg_dump. А `\restrict`
 * и `\unrestrict` — psql-команды, которые pg_dump 17 добавляет со случайным
 * токеном при каждом запуске: оставь их, и файл будет показывать различия
 * после каждой генерации, хотя схема не менялась.
 *
 * Объявление стоит здесь, а не рядом с использующей его функцией: файл
 * выполняется сверху вниз через top-level await, и константа, объявленная
 * ниже вызова, к моменту работы функции ещё не инициализирована.
 */
const NOISE_LINE = /^(SET |SELECT pg_catalog\.set_config|\\restrict |\\unrestrict )/;

await runScript('Снимок схемы', async () => {
  const context = createAppContext();

  // pg_dump берётся из контейнера с Postgres: требовать установленный
  // клиент на машине разработчика незачем, версия там заведомо совпадает
  // с версией сервера.
  const dump = await runPgDump();
  const path = resolve(process.cwd(), 'db', 'schema.sql');

  await writeFile(path, HEADER + cleanUp(dump), 'utf8');

  context.logger.info('db/schema.sql обновлён');
});

function runPgDump(): Promise<string> {
  const args = [
    'compose',
    'exec',
    '-T',
    'postgres',
    'pg_dump',
    '--schema-only',
    '--no-owner',
    '--no-privileges',
    '-U',
    process.env['POSTGRES_USER'] ?? 'polza',
    '-d',
    process.env['POSTGRES_DB'] ?? 'polza',
  ];

  return new Promise((resolvePromise, rejectPromise) => {
    // Без shell: аргументы уходят в процесс как массив, а не склеиваются
    // в строку, которую пришлось бы экранировать.
    const child = spawn('docker', args);

    let stdout = '';
    let stderr = '';

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });

    child.on('error', (error) => {
      rejectPromise(
        new Error(
          'Не удалось запустить docker. Схема снимается через контейнер Postgres, ' +
            `поэтому он должен быть поднят: npm run db:up. Причина: ${error.message}`,
        ),
      );
    });

    child.on('close', (code) => {
      if (code === 0) {
        resolvePromise(stdout);
        return;
      }

      rejectPromise(new Error(`pg_dump завершился с кодом ${code ?? -1}: ${stderr.trim()}`));
    });
  });
}

function cleanUp(dump: string): string {
  const meaningful = dump
    .split(/\r?\n/)
    .filter((line) => !NOISE_LINE.test(line))
    .join('\n');

  return `${meaningful.replace(/\n{3,}/g, '\n\n').trim()}\n`;
}
