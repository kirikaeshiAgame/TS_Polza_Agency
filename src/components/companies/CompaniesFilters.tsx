interface CompaniesFiltersProps {
  readonly cities: readonly string[];
  readonly search: string;
  readonly city: string;
  readonly pageSize: number;
}

/**
 * Фильтры выдачи: поиск по названию и выбор города.
 *
 * Обычная форма с методом GET, без клиентского JavaScript и без состояния.
 * Так получается бесплатно то, что при управлении через useState пришлось бы
 * делать руками: результат отражён в адресной строке, ссылку можно отправить
 * коллеге, кнопки «назад» и «обновить» работают как ожидается, а страница
 * остаётся серверным компонентом.
 *
 * Размер страницы передаётся скрытым полем, чтобы не терялся при смене фильтра.
 */
export function CompaniesFilters({ cities, search, city, pageSize }: CompaniesFiltersProps) {
  return (
    <form className="filters" method="get" action="/companies" role="search">
      <div className="filters__field">
        <label className="filters__label" htmlFor="q">
          Название
        </label>
        <input
          className="filters__input"
          id="q"
          name="q"
          type="search"
          defaultValue={search}
          placeholder="Например: Восток"
          autoComplete="off"
        />
      </div>

      <div className="filters__field">
        <label className="filters__label" htmlFor="city">
          Город
        </label>
        <select className="filters__select" id="city" name="city" defaultValue={city}>
          <option value="">Все города</option>
          {cities.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </div>

      <input type="hidden" name="pageSize" value={pageSize} />

      <div className="filters__actions">
        <button className="button" type="submit">
          Найти
        </button>
        <a className="button button--ghost" href="/companies">
          Сбросить
        </a>
      </div>
    </form>
  );
}
