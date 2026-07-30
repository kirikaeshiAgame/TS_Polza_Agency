-- 001_init.sql — базовая схема справочника компаний.
--
-- Принципы:
--   * справочники городов и категорий вынесены в отдельные таблицы (3НФ) —
--     это делает аналитические запросы читаемыми и защищает от опечаток
--     вроде «Москва » с хвостовым пробелом, попадающих в базу как новое значение;
--   * инварианты предметной области закреплены CHECK-ограничениями, а не только
--     в коде приложения: база — последняя линия обороны;
--   * два ключа дедупликации: технический source_id (внешний идентификатор)
--     и естественный dedup_key (название + город + адрес после нормализации).

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ---------------------------------------------------------------------------
-- Справочники
-- ---------------------------------------------------------------------------

CREATE TABLE cities (
    id   SERIAL PRIMARY KEY,
    name TEXT NOT NULL,

    CONSTRAINT cities_name_key    UNIQUE (name),
    CONSTRAINT cities_name_filled CHECK (btrim(name) <> '')
);

COMMENT ON TABLE cities IS 'Канонические названия городов. Все варианты написания сводятся сюда на этапе загрузки.';

CREATE TABLE categories (
    id   SERIAL PRIMARY KEY,
    name TEXT NOT NULL,

    CONSTRAINT categories_name_key    UNIQUE (name),
    CONSTRAINT categories_name_filled CHECK (btrim(name) <> '')
);

COMMENT ON TABLE categories IS 'Канонические названия категорий (сфер деятельности).';

-- ---------------------------------------------------------------------------
-- Компании
-- ---------------------------------------------------------------------------

CREATE TABLE companies (
    id          BIGSERIAL PRIMARY KEY,
    source_id   TEXT NOT NULL,
    dedup_key   TEXT NOT NULL,

    name        TEXT NOT NULL,
    city_id     INTEGER REFERENCES cities (id) ON DELETE RESTRICT,
    category_id INTEGER REFERENCES categories (id) ON DELETE RESTRICT,
    address     TEXT,

    rating        NUMERIC(2, 1),
    reviews_count INTEGER NOT NULL DEFAULT 0,

    website          TEXT,
    website_is_valid BOOLEAN NOT NULL DEFAULT FALSE,
    phone_e164       TEXT,
    phone_raw        TEXT,
    phone_is_valid   BOOLEAN NOT NULL DEFAULT FALSE,

    source        TEXT NOT NULL,
    first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT companies_source_id_key UNIQUE (source_id),
    CONSTRAINT companies_dedup_key_key UNIQUE (dedup_key),
    CONSTRAINT companies_name_filled   CHECK (btrim(name) <> ''),
    CONSTRAINT companies_rating_range  CHECK (rating IS NULL OR rating BETWEEN 0 AND 5),
    CONSTRAINT companies_reviews_count_non_negative CHECK (reviews_count >= 0),
    CONSTRAINT companies_phone_e164_format CHECK (phone_e164 IS NULL OR phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
    CONSTRAINT companies_source_known CHECK (source IN ('json_pages', 'review_csv'))
);

COMMENT ON COLUMN companies.source_id IS 'Идентификатор из внешней выгрузки (c_000001). Ключ идемпотентного upsert.';
COMMENT ON COLUMN companies.dedup_key IS 'Естественный ключ: нормализованное название | город | нормализованный адрес. Ловит дубли, приехавшие под новым source_id.';
COMMENT ON COLUMN companies.phone_raw IS 'Сырое значение телефона, если оно не прошло валидацию. Данные не выбрасываем — сохраняем для ручного разбора.';
COMMENT ON COLUMN companies.source IS 'Источник, из которого запись попала в базу впервые.';

-- Поиск по названию из UI идёт через ILIKE '%…%' — обычный btree тут бесполезен,
-- поэтому триграммный GIN-индекс.
CREATE INDEX companies_name_trgm_idx ON companies USING gin (name gin_trgm_ops);

-- Фильтр по городу и аналитика по категориям.
CREATE INDEX companies_city_id_idx     ON companies (city_id);
CREATE INDEX companies_category_id_idx ON companies (category_id);

-- Запрос «средний рейтинг по городам среди компаний с 10+ отзывами».
CREATE INDEX companies_reviews_count_idx ON companies (reviews_count)
    WHERE reviews_count >= 10;

-- Стабильная сортировка выдачи в UI.
CREATE INDEX companies_rating_desc_idx ON companies (rating DESC NULLS LAST, id);

-- ---------------------------------------------------------------------------
-- Псевдонимы внешних идентификаторов
-- ---------------------------------------------------------------------------

-- Одна и та же компания приезжает из разных выгрузок под разными source_id
-- (см. ANOMALIES.md, класс soft_duplicate). Мы не создаём вторую запись,
-- но обязаны помнить связь: иначе повторная загрузка снова будет считать
-- такую строку «новой», и импорт перестанет быть идемпотентным.
CREATE TABLE company_source_aliases (
    source_id  TEXT PRIMARY KEY,
    company_id BIGINT NOT NULL REFERENCES companies (id) ON DELETE CASCADE,
    reason     TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE company_source_aliases IS 'Внешние id, распознанные как дубли уже загруженной компании.';

CREATE INDEX company_source_aliases_company_idx ON company_source_aliases (company_id);

-- ---------------------------------------------------------------------------
-- Протокол загрузок
-- ---------------------------------------------------------------------------

CREATE TABLE import_runs (
    id     BIGSERIAL PRIMARY KEY,
    source TEXT NOT NULL,

    started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ,
    status      TEXT NOT NULL DEFAULT 'running',

    rows_read          INTEGER NOT NULL DEFAULT 0,
    rows_inserted      INTEGER NOT NULL DEFAULT 0,
    rows_updated       INTEGER NOT NULL DEFAULT 0,
    rows_deduplicated  INTEGER NOT NULL DEFAULT 0,
    rows_rejected      INTEGER NOT NULL DEFAULT 0,
    anomalies_detected INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT import_runs_source_known CHECK (source IN ('json_pages', 'review_csv')),
    CONSTRAINT import_runs_status_known CHECK (status IN ('running', 'succeeded', 'failed'))
);

COMMENT ON TABLE import_runs IS 'По одной строке на каждый запуск загрузки: сколько прочитано, вставлено, отклонено. Позволяет сравнивать прогоны и доказывать идемпотентность.';

CREATE INDEX import_runs_source_started_idx ON import_runs (source, started_at DESC);

-- ---------------------------------------------------------------------------
-- Аномалии данных
-- ---------------------------------------------------------------------------

CREATE TABLE data_anomalies (
    id            BIGSERIAL PRIMARY KEY,
    import_run_id BIGINT NOT NULL REFERENCES import_runs (id) ON DELETE CASCADE,

    kind     TEXT NOT NULL,
    severity TEXT NOT NULL,

    source_id      TEXT,
    line_ref       TEXT,
    field          TEXT,
    raw_value      TEXT,
    resolved_value TEXT,
    note           TEXT,

    detected_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT data_anomalies_severity_known CHECK (severity IN ('info', 'warning', 'critical'))
);

COMMENT ON TABLE data_anomalies IS 'Журнал всего странного, что встретилось при загрузке. ANOMALIES.md генерируется из этой таблицы, а не пишется руками.';
COMMENT ON COLUMN data_anomalies.line_ref IS 'Где именно нашли: «review.csv:37» или «page_003.json[12]».';
COMMENT ON COLUMN data_anomalies.resolved_value IS 'Во что превратилось значение после починки. NULL, если значение отброшено.';

CREATE INDEX data_anomalies_kind_idx ON data_anomalies (kind);
CREATE INDEX data_anomalies_run_idx  ON data_anomalies (import_run_id);

-- ---------------------------------------------------------------------------
-- Отклонённые строки
-- ---------------------------------------------------------------------------

CREATE TABLE rejected_rows (
    id            BIGSERIAL PRIMARY KEY,
    import_run_id BIGINT NOT NULL REFERENCES import_runs (id) ON DELETE CASCADE,

    line_ref TEXT NOT NULL,
    raw      JSONB NOT NULL,
    reasons  TEXT[] NOT NULL,

    rejected_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT rejected_rows_reasons_not_empty CHECK (cardinality(reasons) > 0)
);

COMMENT ON TABLE rejected_rows IS 'Строки, которые невозможно загрузить (нет идентичности). Сырое содержимое сохраняется целиком — ничего не теряется молча.';

CREATE INDEX rejected_rows_run_idx ON rejected_rows (import_run_id);

-- ---------------------------------------------------------------------------
-- Служебное: автообновление updated_at
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER companies_set_updated_at
    BEFORE UPDATE ON companies
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();
