import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

/**
 * Проверка страницы /companies целиком: браузер → серверный рендер → Postgres.
 *
 * Здесь нет моков: если сломается SQL, отвалится соединение или потеряется
 * фильтр при переходе на вторую страницу — тест это увидит.
 *
 * Скриншоты складываются в docs/screenshots и попадают в README как
 * доказательство работы (задача 2). Делает их тот же прогон, который проверяет
 * поведение, — значит, на картинках заведомо рабочее состояние, а не то,
 * что удалось поймать вручную в удачный момент.
 */

const SCREENSHOTS = 'docs/screenshots';

/**
 * Дожидается, пока результат действительно виден пользователю.
 *
 * Это не перестраховка. Next.js стримит страницу: сначала уходит оболочка
 * с заглушкой из `loading.tsx`, а содержимое приезжает следом и подставляется
 * React-ом. В промежутке разметка результата уже есть в DOM, но ещё скрыта —
 * а `toHaveCount` и `toContainText` видимость не проверяют и проходят на скрытых
 * элементах. Первые скриншоты из-за этого поймали именно заглушку «Загружаем
 * данные…», хотя все проверки были зелёными. Проверка `toBeVisible` привязывает
 * тест к тому, что реально показано на экране.
 */
async function waitForVisibleResults(page: Page): Promise<void> {
  await expect(page.getByTestId('result-summary')).toBeVisible();
  await expect(page.locator('.filters')).toBeVisible();
}

test.describe('Страница /companies', () => {
  test('открывается и показывает таблицу компаний', async ({ page }) => {
    await page.goto('/companies');
    await waitForVisibleResults(page);

    await expect(page.getByRole('heading', { name: 'Справочник компаний' })).toBeVisible();
    await expect(page.getByTestId('result-summary')).toContainText('Найдено компаний:');
    await expect(page.locator('table.table')).toBeVisible();

    // В базе после полной загрузки 1184 компании; на первой странице — 25.
    await expect(page.locator('table.table tbody tr')).toHaveCount(25);

    await page.screenshot({ path: `${SCREENSHOTS}/01-companies-list.png` });
  });

  test('корень сайта ведёт на /companies', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveURL(/\/companies$/);
    await waitForVisibleResults(page);
  });

  test('поиск по названию сужает выдачу', async ({ page }) => {
    await page.goto('/companies');
    await waitForVisibleResults(page);

    const before = await page.locator('table.table tbody tr').count();

    await page.getByLabel('Название').fill('Восток');
    await page.getByRole('button', { name: 'Найти' }).click();

    await waitForVisibleResults(page);
    await expect(page.getByTestId('result-summary')).toContainText('поиск: «Восток»');
    await expect(page.locator('table.table')).toBeVisible();

    const names = page.locator('.company-name');
    const count = await names.count();

    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThanOrEqual(before);

    // Каждая найденная компания действительно содержит искомое в названии.
    for (const name of await names.allInnerTexts()) {
      expect(name.toLowerCase()).toContain('восток');
    }

    // Фильтр отражён в адресной строке — ссылкой можно поделиться.
    await expect(page).toHaveURL(/[?&]q=/);

    await page.screenshot({ path: `${SCREENSHOTS}/02-search-by-name.png` });
  });

  test('фильтр по городу оставляет только выбранный город', async ({ page }) => {
    await page.goto('/companies');
    await waitForVisibleResults(page);

    await page.getByLabel('Город').selectOption('Казань');
    await page.getByRole('button', { name: 'Найти' }).click();

    await waitForVisibleResults(page);
    await expect(page.getByTestId('result-summary')).toContainText('город: Казань');
    await expect(page.locator('table.table')).toBeVisible();

    const cityCells = page.locator('table.table tbody tr td:nth-child(3)');

    expect(await cityCells.count()).toBeGreaterThan(0);

    for (const city of await cityCells.allInnerTexts()) {
      expect(city.trim()).toBe('Казань');
    }

    await page.screenshot({ path: `${SCREENSHOTS}/03-filter-by-city.png` });
  });

  test('поиск и фильтр работают вместе', async ({ page }) => {
    await page.goto('/companies?q=%D0%92%D0%BE%D1%81%D1%82%D0%BE%D0%BA&city=%D0%A3%D1%84%D0%B0');
    await waitForVisibleResults(page);

    const summary = page.getByTestId('result-summary');
    await expect(summary).toContainText('город: Уфа');
    await expect(summary).toContainText('поиск: «Восток»');
    await expect(page.locator('table.table')).toBeVisible();

    for (const city of await page.locator('table.table tbody tr td:nth-child(3)').allInnerTexts()) {
      expect(city.trim()).toBe('Уфа');
    }

    await page.screenshot({ path: `${SCREENSHOTS}/04-search-and-filter.png` });
  });

  test('по несуществующему названию показывает пустое состояние, а не ошибку', async ({ page }) => {
    await page.goto('/companies?q=такой-компании-точно-нет');
    await waitForVisibleResults(page);

    await expect(page.getByTestId('result-summary')).toContainText('Ничего не найдено');
    await expect(page.getByTestId('empty-state')).toBeVisible();
    await expect(page.locator('table.table')).toHaveCount(0);

    await page.screenshot({ path: `${SCREENSHOTS}/05-empty-result.png` });
  });

  test('переход на вторую страницу не сбрасывает фильтр', async ({ page }) => {
    await page.goto('/companies?city=%D0%9C%D0%BE%D1%81%D0%BA%D0%B2%D0%B0');
    await waitForVisibleResults(page);

    const firstPageNames = await page.locator('.company-name').allInnerTexts();

    await page.getByRole('link', { name: 'Вперёд' }).click();

    await expect(page).toHaveURL(/page=2/);
    await waitForVisibleResults(page);

    // Главное: город остался и в запросе, и в выдаче.
    await expect(page).toHaveURL(/city=/);
    await expect(page.getByTestId('result-summary')).toContainText('город: Москва');

    const secondPageNames = await page.locator('.company-name').allInnerTexts();

    expect(secondPageNames).not.toEqual(firstPageNames);

    for (const city of await page.locator('table.table tbody tr td:nth-child(3)').allInnerTexts()) {
      expect(city.trim()).toBe('Москва');
    }

    await page.screenshot({ path: `${SCREENSHOTS}/06-pagination-keeps-filter.png` });
  });

  test('кнопка «Сбросить» возвращает полную выдачу', async ({ page }) => {
    await page.goto('/companies?q=%D0%92%D0%BE%D1%81%D1%82%D0%BE%D0%BA');
    await waitForVisibleResults(page);

    await page.getByRole('link', { name: 'Сбросить' }).click();

    await expect(page).toHaveURL(/\/companies$/);
    await waitForVisibleResults(page);
    await expect(page.getByTestId('result-summary')).not.toContainText('поиск:');
  });

  test('не ломается на попытке SQL-инъекции в поиске', async ({ page }) => {
    await page.goto("/companies?q=';%20DROP%20TABLE%20companies;%20--");
    await waitForVisibleResults(page);

    // Таблица на месте: следующий запрос по-прежнему отдаёт данные.
    await page.goto('/companies');
    await waitForVisibleResults(page);
    await expect(page.getByTestId('result-summary')).toContainText('Найдено компаний:');
  });
});

test.describe('GET /api/companies', () => {
  test('отдаёт JSON с постраничной разбивкой', async ({ request }) => {
    const response = await request.get('/api/companies');

    expect(response.ok()).toBe(true);

    const body = (await response.json()) as {
      items: unknown[];
      total: number;
      page: number;
      pageSize: number;
      pageCount: number;
    };

    expect(body.total).toBeGreaterThan(0);
    expect(body.page).toBe(1);
    expect(body.items).toHaveLength(body.pageSize);
    expect(body.pageCount).toBe(Math.ceil(body.total / body.pageSize));
  });

  test('применяет фильтры и отдаёт их обратно', async ({ request }) => {
    const response = await request.get('/api/companies', {
      params: { q: 'Восток', city: 'Уфа' },
    });

    const body = (await response.json()) as {
      items: { name: string; city: string }[];
      total: number;
      filters: { search: string; city: string };
    };

    expect(body.filters).toEqual({ search: 'Восток', city: 'Уфа' });
    expect(body.total).toBe(body.items.length);

    for (const item of body.items) {
      expect(item.name.toLowerCase()).toContain('восток');
      expect(item.city).toBe('Уфа');
    }
  });

  test('ограничивает размер страницы сверху', async ({ request }) => {
    const response = await request.get('/api/companies', { params: { pageSize: '100000' } });
    const body = (await response.json()) as { pageSize: number };

    expect(body.pageSize).toBeLessThanOrEqual(100);
  });
});
