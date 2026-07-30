import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { z } from 'zod';

import type { DataSource, RawCompanyRow } from '../../domain/company/Company';
import type { CompanySource } from '../../domain/ports/CompanySource';
import type { Logger } from '../../domain/ports/Logger';

/**
 * Схема страницы выгрузки.
 *
 * Документации к формату нет, поэтому схема выведена из данных и намеренно
 * снисходительна: проверяется только конверт (`items` — массив объектов),
 * а сами поля записи не типизируются. Разбор значений — работа нормализатора,
 * и дублировать её в схеме значило бы получить два места, где живёт правда
 * о допустимых значениях.
 *
 * `passthrough` вместо `strict`: если в выгрузке появится новое поле,
 * загрузка не должна падать — незнакомые поля просто не используются.
 */
const pageSchema = z
  .object({
    page: z.number().int().positive().optional(),
    per_page: z.number().int().positive().optional(),
    total: z.number().int().nonnegative().optional(),
    items: z.array(z.record(z.unknown())),
  })
  .passthrough();

const PAGE_FILE_PATTERN = /^page_\d+\.json$/i;

/**
 * Источник компаний из каталога с постраничной JSON-выгрузкой.
 *
 * Файлы читаются по одному и в порядке имён: `page_002.json` идёт после
 * `page_001.json`, а не после `page_010.json`, как получилось бы при обычной
 * лексикографической сортировке в других раскладках. Порядок важен для
 * воспроизводимости — при дедупликации «первой» должна оставаться одна
 * и та же запись между прогонами.
 */
export class JsonPageDirectorySource implements CompanySource {
  readonly source: DataSource = 'json_pages';

  constructor(
    private readonly directory: string,
    private readonly logger: Logger,
  ) {}

  get description(): string {
    return `JSON-страницы из ${this.directory}`;
  }

  async *rows(): AsyncIterable<RawCompanyRow> {
    const files = await this.listPageFiles();

    if (files.length === 0) {
      throw new Error(
        `В каталоге ${this.directory} не найдено файлов page_*.json — проверьте DATA_PACK_DIR`,
      );
    }

    let declaredTotal: number | undefined;
    let actualTotal = 0;

    for (const file of files) {
      const page = await this.readPage(file);

      declaredTotal ??= page.total;
      actualTotal += page.items.length;

      for (const [index, item] of page.items.entries()) {
        yield { lineRef: `${basename(file)}[${index}]`, values: item };
      }
    }

    // Расхождение объявленного и фактического количества — само по себе
    // находка: пропущенная страница выглядела бы как «данных стало меньше».
    if (declaredTotal !== undefined && declaredTotal !== actualTotal) {
      this.logger.warn(
        `Выгрузка объявляет total=${declaredTotal}, а страниц прочитано на ${actualTotal} записей`,
      );
    }
  }

  private async listPageFiles(): Promise<string[]> {
    const entries = await readdir(this.directory);

    return entries
      .filter((name) => PAGE_FILE_PATTERN.test(name))
      .sort((a, b) => extractPageNumber(a) - extractPageNumber(b))
      .map((name) => join(this.directory, name));
  }

  private async readPage(path: string): Promise<z.infer<typeof pageSchema>> {
    const content = await readFile(path, 'utf8');

    let json: unknown;

    try {
      json = JSON.parse(content);
    } catch (error) {
      throw new Error(
        `${basename(path)}: некорректный JSON — ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }

    const parsed = pageSchema.safeParse(json);

    if (!parsed.success) {
      throw new Error(
        `${basename(path)}: неожидаемая структура страницы — ${parsed.error.issues
          .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
          .join('; ')}`,
      );
    }

    return parsed.data;
  }
}

function extractPageNumber(fileName: string): number {
  return Number.parseInt(/\d+/.exec(fileName)?.[0] ?? '0', 10);
}
