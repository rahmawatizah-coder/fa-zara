-- ============================================================
-- 25b-ftq-reklasifikasi-jalankan.sql — PINDAHKAN data FTQ lama dari Others ke Wrong Cavity / Bent Terminal
-- Jalankan SETELAH memeriksa hasil 25a. Pola di bawah HARUS sama dengan pola di 25a.
-- Yang berubah hanya kolom "problem" pada baris berkategori Others/Other yang deskripsinya cocok.
-- Baris yang cocok KEDUANYA (konflik) dibiarkan di Others. Data lain tidak disentuh.
-- Sebelum diubah, id + kategori lama disimpan di tabel cadangan ftq_problem_backup (bisa dikembalikan, lihat bawah).
-- Aman diulang: baris yang sudah pindah tidak berkategori Others lagi, jadi tidak diproses dua kali.
-- ============================================================
create table if not exists public.ftq_problem_backup (
  id           bigint,
  problem_lama text,
  problem_baru text,
  diubah_pada  timestamptz not null default now()
);
alter table public.ftq_problem_backup enable row level security;   -- tanpa policy = tidak bisa diakses lewat API aplikasi

with p as (
  select '(wrong|salah)\W*(cav|cavity)|(cav|cavity)\W*(wrong|salah)'                     as rx_wc,
         '(bent|bengkok|bend)\W*(term|terminal)|(term|terminal)\W*(bent|bengkok|bend)'  as rx_bt
),
pilih as (
  select f.id, f.problem as lama,
         case when f.description ~* p.rx_wc and not (f.description ~* p.rx_bt) then 'Wrong Cavity'
              when f.description ~* p.rx_bt and not (f.description ~* p.rx_wc) then 'Bent Terminal'
         end as baru
  from public.ftq f, p
  where lower(trim(f.problem)) in ('other', 'others')
),
cadangan as (
  insert into public.ftq_problem_backup (id, problem_lama, problem_baru)
  select id, lama, baru from pilih where baru is not null
  returning id
)
update public.ftq f
set problem = pilih.baru
from pilih
where f.id = pilih.id and pilih.baru is not null;

-- Hasil: jumlah baris yang dipindahkan (dari cadangan, terbaru)
select problem_baru, count(*) as baris_dipindah
from public.ftq_problem_backup
where diubah_pada > now() - interval '10 minutes'
group by problem_baru;

-- ------------------------------------------------------------
-- UNTUK MENGEMBALIKAN (jalankan hanya bila perlu):
--   update public.ftq f set problem = b.problem_lama
--   from public.ftq_problem_backup b
--   where f.id = b.id and f.problem = b.problem_baru;
-- ------------------------------------------------------------
