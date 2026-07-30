import type { CompanyView } from '../../domain/company/Company';
import type { CompanyRepository } from '../../domain/ports/CompanyRepository';

export const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

/** Параметры, пришедшие из строки запроса, — ещё не проверенные. */
export interface ListCompaniesInput {
  readonly search?: string | undefined;
  readonly city?: string | undefined;
  readonly page?: string | number | undefined;
  readonly pageSize?: string | number | undefined;
}

export interface ListCompaniesOutput {
  readonly items: readonly CompanyView[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly pageCount: number;
  /** Фильтры в нормализованном виде — их же показывает интерфейс. */
  readonly appliedSearch: string;
  readonly appliedCity: string;
}

/**
 * Выдача компаний для страницы `/companies`.
 *
 * Обязанность use-case — привести недоверенный ввод из строки запроса
 * к осмысленным значениям: `?page=abc`, `?page=-5` и `?pageSize=100000`
 * не должны ни ломать запрос, ни превращаться в выгрузку всей таблицы.
 * Компоненты страницы этим не занимаются — они получают готовый результат.
 */
export class ListCompaniesUseCase {
  constructor(private readonly repository: CompanyRepository) {}

  async execute(input: ListCompaniesInput): Promise<ListCompaniesOutput> {
    const search = normalizeText(input.search);
    const city = normalizeText(input.city);
    const pageSize = clampPageSize(input.pageSize);
    const requestedPage = clampPage(input.page);

    const result = await this.repository.list({
      search: search === '' ? undefined : search,
      city: city === '' ? undefined : city,
      page: requestedPage,
      pageSize,
    });

    const pageCount = Math.max(1, Math.ceil(result.total / pageSize));

    return {
      items: result.items,
      total: result.total,
      page: requestedPage,
      pageSize,
      pageCount,
      appliedSearch: search,
      appliedCity: city,
    };
  }

  /** Города, по которым есть компании, — для выпадающего списка фильтра. */
  async availableCities(): Promise<readonly string[]> {
    return this.repository.listCities();
  }
}

function normalizeText(value: string | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

function clampPage(value: string | number | undefined): number {
  const parsed = toInteger(value);

  return parsed === null || parsed < 1 ? 1 : parsed;
}

function clampPageSize(value: string | number | undefined): number {
  const parsed = toInteger(value);

  if (parsed === null || parsed < 1) {
    return DEFAULT_PAGE_SIZE;
  }

  return Math.min(parsed, MAX_PAGE_SIZE);
}

function toInteger(value: string | number | undefined): number | null {
  if (value === undefined) {
    return null;
  }

  const parsed = typeof value === 'number' ? value : Number.parseInt(value, 10);

  return Number.isInteger(parsed) ? parsed : null;
}
