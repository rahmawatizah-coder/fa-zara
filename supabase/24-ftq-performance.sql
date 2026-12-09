-- ============================================================
-- 24-ftq-performance.sql
-- Fondasi optimasi server-side FTQ.
-- Aman dijalankan berulang kali. Tidak mengubah/menghapus data FTQ.
-- Jalankan SETELAH memastikan project memakai tabel public.ftq dan
-- role login yang sudah berjalan di dashboard.
--
-- Fungsi ini bersifat SECURITY INVOKER (default), sehingga RLS tabel
-- FTQ tetap berlaku untuk pengguna yang memanggil RPC.
-- ============================================================

-- Indeks untuk filter tanggal dan urutan tabel.
create index if not exists ftq_date_id_desc_idx
  on public.ftq (date desc, id desc);

-- Indeks ekspresi untuk filter Model/Family yang mengabaikan spasi,
-- tanda hubung, underscore, titik, dan kapitalisasi.
create index if not exists ftq_model_norm_idx
  on public.ftq ((regexp_replace(lower(coalesce(model, '')), '[[:space:]_.-]+', '', 'g')));

create index if not exists ftq_family_norm_idx
  on public.ftq ((regexp_replace(lower(coalesce(family, '')), '[[:space:]_.-]+', '', 'g')));

create index if not exists ftq_problem_lower_idx
  on public.ftq ((lower(coalesce(problem, ''))));

-- Satu RPC mengembalikan:
--   rows       : hanya 1 halaman data tabel
--   total_count: jumlah seluruh baris yang cocok dengan filter
--   kpis       : agregasi KPI di database
--   charts     : agregasi grafik Model/Problem/Family
--   top3       : ranking problem
--   trend      : tren bulanan mulai Januari 2026 (sesuai dashboard saat ini)
--   position   : IB dan ROB (keduanya tetap disertakan walau nilainya 0)
--   options    : pilihan filter dari seluruh data, termasuk baris tersembunyi
--
-- Catatan: p_hidden_ids hanya untuk menyembunyikan baris dari tampilan.
-- p_max_day menghitung total Qty per tanggal + Model + Family dari SELURUH
-- tabel sebelum filter dashboard, mengikuti perilaku dashboard saat ini.
create or replace function public.ftq_dashboard_bundle(
  p_page integer default 1,
  p_page_size integer default 50,
  p_year text default null,
  p_month text default null,
  p_date_from date default null,
  p_date_to date default null,
  p_model text default null,
  p_family text default null,
  p_problem text default null,
  p_problem_exact boolean default false,
  p_hidden_ids bigint[] default null,
  p_max_day integer default null,
  p_sort text default null
)
returns jsonb
language sql
stable
set search_path = public
as $$
with raw as (
  select
    f.*,
    sum(coalesce(f.qty, 0)) over (
      partition by
        f.date,
        regexp_replace(lower(coalesce(f.model, '')), '[[:space:]_.-]+', '', 'g'),
        regexp_replace(lower(coalesce(f.family, '')), '[[:space:]_.-]+', '', 'g')
    ) as day_total
  from public.ftq f
),
model_counts as (
  select
    regexp_replace(lower(coalesce(model, '')), '[[:space:]_.-]+', '', 'g') as norm,
    model as value,
    count(*) as cnt
  from raw
  where nullif(trim(coalesce(model, '')), '') is not null
  group by 1, 2
),
model_ranked as (
  select norm, value,
         row_number() over (partition by norm order by cnt desc, length(value) desc, value) as rn
  from model_counts
),
family_counts as (
  select
    regexp_replace(lower(coalesce(family, '')), '[[:space:]_.-]+', '', 'g') as norm,
    family as value,
    count(*) as cnt
  from raw
  where nullif(trim(coalesce(family, '')), '') is not null
  group by 1, 2
),
family_ranked as (
  select norm, value,
         row_number() over (partition by norm order by cnt desc, length(value) desc, value) as rn
  from family_counts
),
canonical as (
  select
    r.*,
    coalesce(m.value, r.model) as model_display,
    coalesce(f.value, r.family) as family_display
  from raw r
  left join model_ranked m
    on m.norm = regexp_replace(lower(coalesce(r.model, '')), '[[:space:]_.-]+', '', 'g') and m.rn = 1
  left join family_ranked f
    on f.norm = regexp_replace(lower(coalesce(r.family, '')), '[[:space:]_.-]+', '', 'g') and f.rn = 1
),
filtered as (
  select c.*
  from canonical c
  where
    (coalesce(cardinality(p_hidden_ids), 0) = 0 or not (c.id = any(p_hidden_ids)))
    and (p_year is null or p_year = '' or to_char(c.date, 'YYYY') = p_year)
    and (p_month is null or p_month = '' or to_char(c.date, 'MM') = p_month)
    and (p_date_from is null or c.date >= p_date_from)
    and (p_date_to is null or c.date <= p_date_to)
    and (p_model is null or p_model = '' or
         regexp_replace(lower(coalesce(c.model, '')), '[[:space:]_.-]+', '', 'g') =
         regexp_replace(lower(p_model), '[[:space:]_.-]+', '', 'g'))
    and (p_family is null or p_family = '' or
         regexp_replace(lower(coalesce(c.family, '')), '[[:space:]_.-]+', '', 'g') =
         regexp_replace(lower(p_family), '[[:space:]_.-]+', '', 'g'))
    and (p_problem is null or p_problem = '' or
         (case when p_problem_exact
           then lower(coalesce(c.problem, '')) = lower(p_problem)
           else lower(coalesce(c.problem, '')) like '%' || lower(p_problem) || '%'
          end))
    and (p_max_day is null or p_max_day <= 0 or c.day_total <= p_max_day)
),
page_rows as (
  select *
  from filtered
  order by
    case when p_sort = 'qty' then qty end desc nulls last,
    date desc,
    id desc
  limit greatest(1, least(coalesce(p_page_size, 50), 500))
  offset (greatest(coalesce(p_page, 1), 1) - 1) * greatest(1, least(coalesce(p_page_size, 50), 500))
),
model_chart as (
  select model_display as label, sum(coalesce(qty, 0))::numeric as value
  from filtered
  where nullif(trim(coalesce(model_display, '')), '') is not null
  group by model_display
  order by value desc, label
),
problem_chart as (
  select problem as label, sum(coalesce(qty, 0))::numeric as value
  from filtered
  where nullif(trim(coalesce(problem, '')), '') is not null
  group by problem
  order by value desc, label
),
family_chart as (
  select family_display as label, sum(coalesce(qty, 0))::numeric as value
  from filtered
  where nullif(trim(coalesce(family_display, '')), '') is not null
  group by family_display
  order by value desc, label
),
monthly_chart as (
  select to_char(date_trunc('month', date), 'YYYY-MM') as ym,
         sum(coalesce(qty, 0))::numeric as value
  from filtered
  where date >= date '2026-01-01'
  group by date_trunc('month', date)
  order by ym
),
position_chart as (
  select upper(trim(coalesce(posisi, ''))) as label,
         sum(coalesce(qty, 0))::numeric as value
  from filtered
  where upper(trim(coalesce(posisi, ''))) in ('IB', 'ROB')
  group by upper(trim(coalesce(posisi, '')))
),
option_years as (
  select coalesce(jsonb_agg(y order by y), '[]'::jsonb) as vals
  from (select distinct to_char(date, 'YYYY') as y from raw) x
),
option_models as (
  select coalesce(jsonb_agg(v order by v), '[]'::jsonb) as vals
  from (select distinct model_display as v from canonical where nullif(trim(coalesce(model_display, '')), '') is not null) x
),
option_families as (
  select coalesce(jsonb_agg(v order by v), '[]'::jsonb) as vals
  from (select distinct family_display as v from canonical where nullif(trim(coalesce(family_display, '')), '') is not null) x
),
option_problems as (
  select coalesce(jsonb_agg(v order by v), '[]'::jsonb) as vals
  from (select distinct problem as v from raw where nullif(trim(coalesce(problem, '')), '') is not null) x
),
summary as (
  select
    count(*)::bigint as total_rows,
    count(distinct regexp_replace(lower(coalesce(model, '')), '[[:space:]_.-]+', '', 'g'))::bigint as total_model,
    coalesce(sum(qty), 0)::numeric as total_defect,
    count(distinct nullif(trim(problem), ''))::bigint as total_problem,
    count(distinct regexp_replace(lower(coalesce(family, '')), '[[:space:]_.-]+', '', 'g'))::bigint as total_family
  from filtered
)
select jsonb_build_object(
  'rows', coalesce((
    select jsonb_agg(
      (to_jsonb(p) - 'model_display' - 'family_display' - 'day_total') ||
      jsonb_build_object(
        'model', p.model_display,
        'family', p.family_display,
        '_day_total', p.day_total
      )
      order by
        case when p_sort = 'qty' then p.qty end desc nulls last,
        p.date desc,
        p.id desc
    ) from page_rows p
  ), '[]'::jsonb),
  'total_count', (select total_rows from summary),
  'page', greatest(coalesce(p_page, 1), 1),
  'page_size', greatest(1, least(coalesce(p_page_size, 50), 500)),
  'kpis', (select jsonb_build_object(
    'total_model', total_model,
    'total_defect', total_defect,
    'total_problem', total_problem,
    'total_family', total_family
  ) from summary),
  'charts', jsonb_build_object(
    'model', coalesce((select jsonb_agg(to_jsonb(x)) from model_chart x), '[]'::jsonb),
    'problem', coalesce((select jsonb_agg(to_jsonb(x)) from problem_chart x), '[]'::jsonb),
    'family', coalesce((select jsonb_agg(to_jsonb(x)) from family_chart x), '[]'::jsonb)
  ),
  'top3', coalesce((
    select jsonb_agg(to_jsonb(x)) from (
      select label, value from problem_chart order by value desc, label limit 3
    ) x
  ), '[]'::jsonb),
  'trend', coalesce((select jsonb_agg(to_jsonb(x) order by x.ym) from monthly_chart x), '[]'::jsonb),
  'position', jsonb_build_array(
    jsonb_build_object('label', 'IB', 'value', coalesce((select value from position_chart where label = 'IB'), 0)),
    jsonb_build_object('label', 'ROB', 'value', coalesce((select value from position_chart where label = 'ROB'), 0))
  ),
  'options', jsonb_build_object(
    'years', (select vals from option_years),
    'models', (select vals from option_models),
    'families', (select vals from option_families),
    'problems', (select vals from option_problems)
  )
);
$$;

-- RPC hanya dapat dipanggil oleh pengguna yang sudah login.
revoke all on function public.ftq_dashboard_bundle(
  integer, integer, text, text, date, date, text, text, text, boolean, bigint[], integer, text
) from public, anon;
grant execute on function public.ftq_dashboard_bundle(
  integer, integer, text, text, date, date, text, text, text, boolean, bigint[], integer, text
) to authenticated;

notify pgrst, 'reload schema';

-- Pemeriksaan setelah menjalankan:
-- select indexname from pg_indexes where schemaname='public' and tablename='ftq' and indexname like 'ftq_%idx';
-- select public.ftq_dashboard_bundle(p_page := 1, p_page_size := 5);
