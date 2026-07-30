import { NextResponse } from 'next/server';

import { createAppContext, createListCompaniesUseCase } from '@/infrastructure/composition';

// Обращение к базе на каждый запрос: кэшировать выдачу нельзя.
export const dynamic = 'force-dynamic';

/**
 * GET /api/companies — та же выдача, что на странице, но в JSON.
 *
 * Route Handler здесь не дублирует страницу: оба входа вызывают один и тот же
 * use-case, и вся логика разбора параметров, ограничения размера страницы
 * и SQL живёт в одном месте. Роут нужен как программный доступ к данным
 * и как точка проверки в e2e-тестах — там можно утверждать про числа,
 * а не про вёрстку.
 *
 * Параметры: q, city, page, pageSize.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);

  const context = createAppContext();
  const useCase = createListCompaniesUseCase(context);

  try {
    const result = await useCase.execute({
      search: url.searchParams.get('q') ?? undefined,
      city: url.searchParams.get('city') ?? undefined,
      page: url.searchParams.get('page') ?? undefined,
      pageSize: url.searchParams.get('pageSize') ?? undefined,
    });

    return NextResponse.json({
      items: result.items,
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
      pageCount: result.pageCount,
      filters: { search: result.appliedSearch, city: result.appliedCity },
    });
  } catch (error) {
    context.logger.error('GET /api/companies завершился ошибкой', {
      message: error instanceof Error ? error.message : String(error),
    });

    // Текст ошибки базы наружу не отдаём: в нём бывают имена хостов
    // и пользователей. Подробности остаются в логах сервера.
    return NextResponse.json({ error: 'Не удалось получить данные из базы' }, { status: 503 });
  }
}
