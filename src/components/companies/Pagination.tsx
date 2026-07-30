interface PaginationProps {
  readonly page: number;
  readonly pageCount: number;
  /** Текущие параметры запроса — переносятся в ссылки, чтобы не терять фильтры. */
  readonly params: Readonly<Record<string, string>>;
}

/**
 * Переход по страницам обычными ссылками.
 *
 * Фильтры переносятся в каждую ссылку: без этого переход на вторую страницу
 * сбрасывал бы поиск, и пользователь оказывался бы во всей таблице.
 */
export function Pagination({ page, pageCount, params }: PaginationProps) {
  if (pageCount <= 1) {
    return null;
  }

  const hrefFor = (target: number): string => {
    const query = new URLSearchParams(params);
    query.set('page', String(target));

    return `/companies?${query.toString()}`;
  };

  const isFirst = page <= 1;
  const isLast = page >= pageCount;

  return (
    <nav className="pagination" aria-label="Постраничная навигация">
      <a
        className="button button--ghost pagination__link"
        href={hrefFor(page - 1)}
        aria-disabled={isFirst}
        // Отключённая ссылка не должна быть в порядке обхода табом.
        tabIndex={isFirst ? -1 : undefined}
        rel="prev"
      >
        Назад
      </a>

      <span className="pagination__status">
        Страница {page} из {pageCount}
      </span>

      <a
        className="button button--ghost pagination__link"
        href={hrefFor(page + 1)}
        aria-disabled={isLast}
        tabIndex={isLast ? -1 : undefined}
        rel="next"
      >
        Вперёд
      </a>
    </nav>
  );
}
