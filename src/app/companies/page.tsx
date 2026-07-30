import { CompaniesFilters } from '@/components/companies/CompaniesFilters';
import { CompaniesTable } from '@/components/companies/CompaniesTable';
import { Pagination } from '@/components/companies/Pagination';
import { createAppContext, createListCompaniesUseCase } from '@/infrastructure/composition';

/**
 * В Next.js 15 searchParams приходит промисом: страница может начать
 * рендериться до того, как параметры запроса разобраны.
 */
interface CompaniesPageProps {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

// Данные меняются загрузками, а не запросами: кэшировать выдачу нельзя,
// иначе после повторного импорта страница показывала бы прошлое состояние.
export const dynamic = 'force-dynamic';

/**
 * Страница /companies — серверный компонент.
 *
 * Запрос к Postgres выполняется на сервере при рендере: браузер получает
 * готовый HTML, строка подключения к базе в клиент не попадает даже
 * теоретически. Отдельный роут для данных здесь не нужен —
 * `/api/companies` существует как второй, программный вход.
 */
export default async function CompaniesPage({ searchParams }: CompaniesPageProps) {
  const params = await searchParams;

  const search = firstValue(params['q']);
  const city = firstValue(params['city']);
  const page = firstValue(params['page']);
  const pageSize = firstValue(params['pageSize']);

  const context = createAppContext();
  const useCase = createListCompaniesUseCase(context);

  let result;
  let cities: readonly string[];

  try {
    [result, cities] = await Promise.all([
      useCase.execute({ search, city, page, pageSize }),
      useCase.availableCities(),
    ]);
  } catch (error) {
    return <DatabaseUnavailable error={error} />;
  }

  const linkParams: Record<string, string> = {};

  if (result.appliedSearch !== '') {
    linkParams['q'] = result.appliedSearch;
  }

  if (result.appliedCity !== '') {
    linkParams['city'] = result.appliedCity;
  }

  linkParams['pageSize'] = String(result.pageSize);

  return (
    <main className="page">
      <h1 className="page__title">Справочник компаний</h1>
      <p className="page__subtitle">
        Данные загружены из выгрузки внутреннего API и review.csv. Поиск по названию, фильтр по
        городу. Всё считается на сервере.
      </p>

      <CompaniesFilters
        cities={cities}
        search={result.appliedSearch}
        city={result.appliedCity}
        pageSize={result.pageSize}
      />

      <p className="result-summary" data-testid="result-summary">
        {result.total === 0
          ? 'Ничего не найдено'
          : `Найдено компаний: ${result.total.toLocaleString('ru-RU')}`}
        {result.appliedCity !== '' && ` · город: ${result.appliedCity}`}
        {result.appliedSearch !== '' && ` · поиск: «${result.appliedSearch}»`}
      </p>

      {result.items.length === 0 ? (
        <p className="notice" data-testid="empty-state">
          По заданным условиям компаний нет. Попробуйте изменить название или выбрать другой город.
        </p>
      ) : (
        <CompaniesTable companies={result.items} />
      )}

      <Pagination page={result.page} pageCount={result.pageCount} params={linkParams} />
    </main>
  );
}

/** Первое значение параметра: `?city=A&city=B` не должен ломать запрос. */
function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * База недоступна или пуста — самая частая причина «страница не работает»
 * при первом запуске. Показываем, что именно сделать, вместо стандартного
 * экрана ошибки Next.js.
 */
function DatabaseUnavailable({ error }: { readonly error: unknown }) {
  return (
    <main className="page">
      <h1 className="page__title">Справочник компаний</h1>
      <div className="notice notice--error">
        <p>
          <strong>Не удалось получить данные из PostgreSQL.</strong>
        </p>
        <p>Проверьте, что база поднята и данные загружены:</p>
        <p>
          <code>npm run setup</code>
        </p>
        <p className="muted">{error instanceof Error ? error.message : String(error)}</p>
      </div>
    </main>
  );
}
