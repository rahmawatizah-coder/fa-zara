-- ============================================================
-- 26b-ftq-reverse-fuse-jalankan.sql — PINDAHKAN data FTQ lama dari Others ke "Reverse Fuse"
-- Jalankan SETELAH memeriksa hasil 26a. Pola di bawah harus sama dengan pola di 26a.
-- Hanya kolom "problem" pada baris berkategori Others/Other yang deskripsinya cocok yang berubah.
-- Id + kategori lama disimpan di ftq_problem_backup (bisa dikembalikan). Aman diulang.
-- ============================================================
create table if not exists public.ftq_problem_backup (
  id           bigint,
  problem_lama text,
  problem_baru text,
  diubah_pada  timestamptz not null default now()
);
alter table public.ftq_problem_backup enable row level security;

with p as (select '(reverse|reversed|terbalik|balik)\W*fuse|fuse\W*(reverse|reversed|terbalik|balik)' as rx_rf),
pilih as (
  select f.id, f.problem as lama
  from public.ftq f, p
  where lower(trim(f.problem)) in ('other', 'others') and f.description ~* p.rx_rf
),
cadangan as (
  insert into public.ftq_problem_backup (id, problem_lama, problem_baru)
  select id, lama, 'Reverse Fuse' from pilih
  returning id
)
update public.ftq f set problem = 'Reverse Fuse'
from pilih where f.id = pilih.id;

select problem_baru, count(*) as baris_dipindah
from public.ftq_problem_backup
where diubah_pada > now() - interval '10 minutes' and problem_baru = 'Reverse Fuse'
group by problem_baru;

-- Untuk mengembalikan (hanya bila perlu):
--   update public.ftq f set problem = b.problem_lama
--   from public.ftq_problem_backup b
--   where f.id = b.id and f.problem = b.problem_baru and b.problem_baru = 'Reverse Fuse';
