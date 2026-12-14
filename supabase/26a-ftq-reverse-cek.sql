-- ============================================================
-- 26a-ftq-reverse-cek.sql — PRATINJAU (aman, hanya membaca, tidak mengubah data)
-- Kategori baru "Reverse" menampung semua jenis terbalik: reverse terminal, reverse fuse, reverse clip, dst.
-- Yang akan dipindah ke "Reverse":
--   (a) baris berkategori Others/Other yang deskripsinya mengandung "revers..." atau "terbalik"
--   (b) baris yang sudah terlanjur berkategori "Reverse Fuse" (bila 26b versi lama sudah dijalankan) -> diseragamkan jadi "Reverse"
-- Pola pencarian ada di kolom rx (regex, tidak peka huruf besar/kecil). Salin pola yang sama ke 26b bila diubah.
-- ============================================================

-- 1) Berapa baris + total qty yang akan pindah, per sumber
with p as (select 'revers|terbalik' as rx)
select case when lower(trim(f.problem)) = 'reverse fuse' then 'dari Reverse Fuse (rename)' else 'dari Others' end as sumber,
       count(*) as jumlah_baris, sum(f.qty) as total_qty
from public.ftq f, p
where (lower(trim(f.problem)) in ('other', 'others') and f.description ~* p.rx)
   or lower(trim(f.problem)) = 'reverse fuse'
group by 1
order by 1;

-- 2) Contoh baris yang akan pindah (periksa deskripsinya)
with p as (select 'revers|terbalik' as rx)
select f.id, f.date, f.model, f.family, f.problem as kategori_sekarang, f.description, f.qty
from public.ftq f, p
where (lower(trim(f.problem)) in ('other', 'others') and f.description ~* p.rx)
   or lower(trim(f.problem)) = 'reverse fuse'
order by f.date desc
limit 200;

-- 3) Top problem 7 hari terakhir: SEKARANG vs SESUDAH dipindah
with p as (select 'revers|terbalik' as rx),
minggu as (
  select f.problem as sekarang,
         case when (lower(trim(f.problem)) in ('other', 'others') and f.description ~* p.rx) or lower(trim(f.problem)) = 'reverse fuse'
              then 'Reverse' else f.problem end as sesudah,
         f.qty
  from public.ftq f, p
  where f.date >= current_date - 6
)
select 'sekarang' as kondisi, sekarang as problem, sum(qty) as total_qty from minggu group by sekarang
union all
select 'sesudah', sesudah, sum(qty) from minggu group by sesudah
order by kondisi desc, total_qty desc;
