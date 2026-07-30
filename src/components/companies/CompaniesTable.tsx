import type { CompanyView } from '@/domain/company/Company';

interface CompaniesTableProps {
  readonly companies: readonly CompanyView[];
}

/** Ниже этой оценки рейтинг подсвечивается как слабый. */
const LOW_RATING_THRESHOLD = 4;

export function CompaniesTable({ companies }: CompaniesTableProps) {
  return (
    <div className="table-wrapper">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">Компания</th>
            <th scope="col">Категория</th>
            <th scope="col">Город</th>
            <th scope="col">Рейтинг</th>
            <th scope="col">Отзывы</th>
            <th scope="col">Сайт</th>
            <th scope="col">Телефон</th>
          </tr>
        </thead>
        <tbody>
          {companies.map((company) => (
            <tr key={company.id} data-source-id={company.sourceId}>
              <td>
                <span className="company-name">{company.name}</span>
                {company.address !== null && (
                  <span className="company-address">{company.address}</span>
                )}
              </td>
              <td>
                {company.category === null ? (
                  <span className="muted">— не указана</span>
                ) : (
                  <span className="badge">{company.category}</span>
                )}
              </td>
              <td>{company.city ?? <span className="muted">— не указан</span>}</td>
              <td className="td--numeric">
                <Rating value={company.rating} />
              </td>
              <td className="td--numeric">{company.reviewsCount}</td>
              <td>
                <WebsiteLink url={company.website} />
              </td>
              <td className="td--numeric">
                <PhoneLink e164={company.phone} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Отсутствие оценки показывается прочерком, а не нулём: у 65 компаний
 * в выгрузке есть отзывы, но нет рейтинга, и «0.0» был бы прямой ложью.
 */
function Rating({ value }: { readonly value: number | null }) {
  if (value === null) {
    return <span className="muted">—</span>;
  }

  const modifier = value >= LOW_RATING_THRESHOLD ? 'rating--high' : 'rating--low';

  return <span className={`rating ${modifier}`}>{value.toFixed(1)}</span>;
}

function WebsiteLink({ url }: { readonly url: string | null }) {
  if (url === null) {
    return <span className="muted">—</span>;
  }

  // rel="noreferrer" — ссылки ведут на внешние домены из выгрузки,
  // передавать им адрес нашей страницы незачем.
  return (
    <a href={url} target="_blank" rel="noreferrer noopener">
      {url.replace(/^https?:\/\//, '')}
    </a>
  );
}

/**
 * Телефон хранится в E.164 (`+79161234567`) — так его можно сравнивать
 * и искать. Пользователю показывается привычная запись, а в href уходит
 * каноническая форма: именно её понимают телефонные приложения.
 */
function PhoneLink({ e164 }: { readonly e164: string | null }) {
  if (e164 === null) {
    return <span className="muted">—</span>;
  }

  return <a href={`tel:${e164}`}>{formatRussianPhone(e164)}</a>;
}

function formatRussianPhone(e164: string): string {
  const digits = e164.replace(/\D/g, '');

  if (digits.length !== 11) {
    return e164;
  }

  const national = digits.slice(1);

  return `+7 (${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6, 8)}-${national.slice(8)}`;
}
