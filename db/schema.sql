-- db/schema.sql — снимок текущей схемы базы.
--
-- Файл СГЕНЕРИРОВАН командой `npm run db:schema` (pg_dump --schema-only)
-- и не предназначен для правки руками: изменения схемы вносятся новой
-- миграцией в db/migrations, после чего этот снимок пересобирается.
--
-- Пояснения к решениям — в комментариях миграции db/migrations/001_init.sql
-- и в разделе «Схема базы» файла README.md.

--
-- PostgreSQL database dump
--

-- Dumped from database version 17.10
-- Dumped by pg_dump version 17.10

--
-- Name: pg_trgm; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

--
-- Name: EXTENSION pg_trgm; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION pg_trgm IS 'text similarity measurement and index searching based on trigrams';

--
-- Name: set_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

--
-- Name: categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.categories (
    id integer NOT NULL,
    name text NOT NULL,
    CONSTRAINT categories_name_filled CHECK ((btrim(name) <> ''::text))
);

--
-- Name: TABLE categories; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.categories IS 'Канонические названия категорий (сфер деятельности).';

--
-- Name: categories_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.categories_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: categories_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.categories_id_seq OWNED BY public.categories.id;

--
-- Name: cities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cities (
    id integer NOT NULL,
    name text NOT NULL,
    CONSTRAINT cities_name_filled CHECK ((btrim(name) <> ''::text))
);

--
-- Name: TABLE cities; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.cities IS 'Канонические названия городов. Все варианты написания сводятся сюда на этапе загрузки.';

--
-- Name: cities_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.cities_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: cities_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.cities_id_seq OWNED BY public.cities.id;

--
-- Name: companies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.companies (
    id bigint NOT NULL,
    source_id text NOT NULL,
    dedup_key text NOT NULL,
    name text NOT NULL,
    city_id integer,
    category_id integer,
    address text,
    rating numeric(2,1),
    reviews_count integer DEFAULT 0 NOT NULL,
    website text,
    website_is_valid boolean DEFAULT false NOT NULL,
    phone_e164 text,
    phone_raw text,
    phone_is_valid boolean DEFAULT false NOT NULL,
    source text NOT NULL,
    first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT companies_name_filled CHECK ((btrim(name) <> ''::text)),
    CONSTRAINT companies_phone_e164_format CHECK (((phone_e164 IS NULL) OR (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'::text))),
    CONSTRAINT companies_rating_range CHECK (((rating IS NULL) OR ((rating >= (0)::numeric) AND (rating <= (5)::numeric)))),
    CONSTRAINT companies_reviews_count_non_negative CHECK ((reviews_count >= 0)),
    CONSTRAINT companies_source_known CHECK ((source = ANY (ARRAY['json_pages'::text, 'review_csv'::text])))
);

--
-- Name: COLUMN companies.source_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.companies.source_id IS 'Идентификатор из внешней выгрузки (c_000001). Ключ идемпотентного upsert.';

--
-- Name: COLUMN companies.dedup_key; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.companies.dedup_key IS 'Естественный ключ: нормализованное название | город | нормализованный адрес. Ловит дубли, приехавшие под новым source_id.';

--
-- Name: COLUMN companies.phone_raw; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.companies.phone_raw IS 'Сырое значение телефона, если оно не прошло валидацию. Данные не выбрасываем — сохраняем для ручного разбора.';

--
-- Name: COLUMN companies.source; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.companies.source IS 'Источник, из которого запись попала в базу впервые.';

--
-- Name: companies_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.companies_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: companies_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.companies_id_seq OWNED BY public.companies.id;

--
-- Name: company_source_aliases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_source_aliases (
    source_id text NOT NULL,
    company_id bigint NOT NULL,
    reason text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: TABLE company_source_aliases; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.company_source_aliases IS 'Внешние id, распознанные как дубли уже загруженной компании.';

--
-- Name: data_anomalies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.data_anomalies (
    id bigint NOT NULL,
    import_run_id bigint NOT NULL,
    kind text NOT NULL,
    severity text NOT NULL,
    source_id text,
    line_ref text,
    field text,
    raw_value text,
    resolved_value text,
    note text,
    detected_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT data_anomalies_severity_known CHECK ((severity = ANY (ARRAY['info'::text, 'warning'::text, 'critical'::text])))
);

--
-- Name: TABLE data_anomalies; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.data_anomalies IS 'Журнал всего странного, что встретилось при загрузке. ANOMALIES.md генерируется из этой таблицы, а не пишется руками.';

--
-- Name: COLUMN data_anomalies.line_ref; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.data_anomalies.line_ref IS 'Где именно нашли: «review.csv:37» или «page_003.json[12]».';

--
-- Name: COLUMN data_anomalies.resolved_value; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.data_anomalies.resolved_value IS 'Во что превратилось значение после починки. NULL, если значение отброшено.';

--
-- Name: data_anomalies_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.data_anomalies_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: data_anomalies_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.data_anomalies_id_seq OWNED BY public.data_anomalies.id;

--
-- Name: import_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.import_runs (
    id bigint NOT NULL,
    source text NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    status text DEFAULT 'running'::text NOT NULL,
    rows_read integer DEFAULT 0 NOT NULL,
    rows_inserted integer DEFAULT 0 NOT NULL,
    rows_updated integer DEFAULT 0 NOT NULL,
    rows_deduplicated integer DEFAULT 0 NOT NULL,
    rows_rejected integer DEFAULT 0 NOT NULL,
    anomalies_detected integer DEFAULT 0 NOT NULL,
    CONSTRAINT import_runs_source_known CHECK ((source = ANY (ARRAY['json_pages'::text, 'review_csv'::text]))),
    CONSTRAINT import_runs_status_known CHECK ((status = ANY (ARRAY['running'::text, 'succeeded'::text, 'failed'::text])))
);

--
-- Name: TABLE import_runs; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.import_runs IS 'По одной строке на каждый запуск загрузки: сколько прочитано, вставлено, отклонено. Позволяет сравнивать прогоны и доказывать идемпотентность.';

--
-- Name: import_runs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.import_runs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: import_runs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.import_runs_id_seq OWNED BY public.import_runs.id;

--
-- Name: rejected_rows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.rejected_rows (
    id bigint NOT NULL,
    import_run_id bigint NOT NULL,
    line_ref text NOT NULL,
    raw jsonb NOT NULL,
    reasons text[] NOT NULL,
    rejected_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT rejected_rows_reasons_not_empty CHECK ((cardinality(reasons) > 0))
);

--
-- Name: TABLE rejected_rows; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.rejected_rows IS 'Строки, которые невозможно загрузить (нет идентичности). Сырое содержимое сохраняется целиком — ничего не теряется молча.';

--
-- Name: rejected_rows_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.rejected_rows_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: rejected_rows_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.rejected_rows_id_seq OWNED BY public.rejected_rows.id;

--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    name text NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: categories id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories ALTER COLUMN id SET DEFAULT nextval('public.categories_id_seq'::regclass);

--
-- Name: cities id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cities ALTER COLUMN id SET DEFAULT nextval('public.cities_id_seq'::regclass);

--
-- Name: companies id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.companies ALTER COLUMN id SET DEFAULT nextval('public.companies_id_seq'::regclass);

--
-- Name: data_anomalies id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.data_anomalies ALTER COLUMN id SET DEFAULT nextval('public.data_anomalies_id_seq'::regclass);

--
-- Name: import_runs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.import_runs ALTER COLUMN id SET DEFAULT nextval('public.import_runs_id_seq'::regclass);

--
-- Name: rejected_rows id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rejected_rows ALTER COLUMN id SET DEFAULT nextval('public.rejected_rows_id_seq'::regclass);

--
-- Name: categories categories_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_name_key UNIQUE (name);

--
-- Name: categories categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_pkey PRIMARY KEY (id);

--
-- Name: cities cities_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cities
    ADD CONSTRAINT cities_name_key UNIQUE (name);

--
-- Name: cities cities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cities
    ADD CONSTRAINT cities_pkey PRIMARY KEY (id);

--
-- Name: companies companies_dedup_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.companies
    ADD CONSTRAINT companies_dedup_key_key UNIQUE (dedup_key);

--
-- Name: companies companies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.companies
    ADD CONSTRAINT companies_pkey PRIMARY KEY (id);

--
-- Name: companies companies_source_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.companies
    ADD CONSTRAINT companies_source_id_key UNIQUE (source_id);

--
-- Name: company_source_aliases company_source_aliases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_source_aliases
    ADD CONSTRAINT company_source_aliases_pkey PRIMARY KEY (source_id);

--
-- Name: data_anomalies data_anomalies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.data_anomalies
    ADD CONSTRAINT data_anomalies_pkey PRIMARY KEY (id);

--
-- Name: import_runs import_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.import_runs
    ADD CONSTRAINT import_runs_pkey PRIMARY KEY (id);

--
-- Name: rejected_rows rejected_rows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rejected_rows
    ADD CONSTRAINT rejected_rows_pkey PRIMARY KEY (id);

--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (name);

--
-- Name: companies_category_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX companies_category_id_idx ON public.companies USING btree (category_id);

--
-- Name: companies_city_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX companies_city_id_idx ON public.companies USING btree (city_id);

--
-- Name: companies_name_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX companies_name_trgm_idx ON public.companies USING gin (name public.gin_trgm_ops);

--
-- Name: companies_rating_desc_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX companies_rating_desc_idx ON public.companies USING btree (rating DESC NULLS LAST, id);

--
-- Name: companies_reviews_count_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX companies_reviews_count_idx ON public.companies USING btree (reviews_count) WHERE (reviews_count >= 10);

--
-- Name: company_source_aliases_company_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX company_source_aliases_company_idx ON public.company_source_aliases USING btree (company_id);

--
-- Name: data_anomalies_kind_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX data_anomalies_kind_idx ON public.data_anomalies USING btree (kind);

--
-- Name: data_anomalies_run_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX data_anomalies_run_idx ON public.data_anomalies USING btree (import_run_id);

--
-- Name: import_runs_source_started_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX import_runs_source_started_idx ON public.import_runs USING btree (source, started_at DESC);

--
-- Name: rejected_rows_run_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX rejected_rows_run_idx ON public.rejected_rows USING btree (import_run_id);

--
-- Name: companies companies_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER companies_set_updated_at BEFORE UPDATE ON public.companies FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

--
-- Name: companies companies_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.companies
    ADD CONSTRAINT companies_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id) ON DELETE RESTRICT;

--
-- Name: companies companies_city_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.companies
    ADD CONSTRAINT companies_city_id_fkey FOREIGN KEY (city_id) REFERENCES public.cities(id) ON DELETE RESTRICT;

--
-- Name: company_source_aliases company_source_aliases_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_source_aliases
    ADD CONSTRAINT company_source_aliases_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;

--
-- Name: data_anomalies data_anomalies_import_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.data_anomalies
    ADD CONSTRAINT data_anomalies_import_run_id_fkey FOREIGN KEY (import_run_id) REFERENCES public.import_runs(id) ON DELETE CASCADE;

--
-- Name: rejected_rows rejected_rows_import_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rejected_rows
    ADD CONSTRAINT rejected_rows_import_run_id_fkey FOREIGN KEY (import_run_id) REFERENCES public.import_runs(id) ON DELETE CASCADE;

--
-- PostgreSQL database dump complete
--
