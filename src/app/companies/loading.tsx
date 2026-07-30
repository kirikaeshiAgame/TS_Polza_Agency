/**
 * Показывается, пока серверный компонент ждёт ответа Postgres.
 * Без этого файла при медленном запросе страница выглядела бы зависшей.
 */
export default function Loading() {
  return (
    <main className="page">
      <h1 className="page__title">Справочник компаний</h1>
      <p className="notice">Загружаем данные из PostgreSQL…</p>
    </main>
  );
}
