-- queries.sql — три аналитических запроса из задания.
--
-- Запросы разделены маркерами `-- name: …`; их читает scripts/run-queries.ts,
-- поэтому SQL живёт в одном месте и не дублируется в коде.
-- Проверить вручную:
--   docker compose exec -T postgres psql -U polza -d polza -f - < db/queries.sql

-- name: top_categories_by_company_count
-- Топ-5 категорий по числу компаний.
-- Компании без категории (в выгрузке такие есть) в рейтинг не попадают:
-- «пустая категория» — не категория, а пропуск данных.
SELECT
    cat.name                                                        AS category,
    count(*)                                                        AS companies,
    round(100.0 * count(*) / sum(count(*)) OVER (), 2)              AS share_percent
FROM companies AS c
JOIN categories AS cat ON cat.id = c.category_id
GROUP BY cat.name
ORDER BY companies DESC, category ASC
LIMIT 5;

-- name: avg_rating_by_city
-- Средний рейтинг по городам среди компаний с 10+ отзывами.
-- Условие по отзывам отсекает шум: компания с одним отзывом и оценкой 5.0
-- не должна двигать средний рейтинг города.
-- rating IS NOT NULL — обязательно: у части компаний отзывы есть, а оценки нет,
-- и без этого фильтра count(*) и count(rating) разойдутся.
SELECT
    ci.name                            AS city,
    count(*)                           AS companies,
    round(avg(c.rating), 2)            AS avg_rating,
    min(c.rating)                      AS min_rating,
    max(c.rating)                      AS max_rating
FROM companies AS c
JOIN cities AS ci ON ci.id = c.city_id
WHERE c.reviews_count >= 10
  AND c.rating IS NOT NULL
GROUP BY ci.name
ORDER BY avg_rating DESC, city ASC;

-- name: website_share_by_category
-- Доля компаний с сайтом по категориям.
-- Считаем только валидные сайты: значения вида 'нет сайта' или 'https://'
-- приезжают в выгрузке и формально непусты, но сайтом не являются —
-- поэтому фильтр по website_is_valid, а не по website IS NOT NULL.
SELECT
    cat.name                                                          AS category,
    count(*)                                                          AS companies,
    count(*) FILTER (WHERE c.website_is_valid)                        AS with_website,
    round(
        100.0 * count(*) FILTER (WHERE c.website_is_valid) / count(*),
        2
    )                                                                 AS website_share_percent
FROM companies AS c
JOIN categories AS cat ON cat.id = c.category_id
GROUP BY cat.name
ORDER BY website_share_percent DESC, category ASC;
