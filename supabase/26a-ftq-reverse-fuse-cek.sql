-- ============================================================
-- 26a-ftq-reverse-fuse-cek.sql — PRATINJAU (aman, hanya membaca, tidak mengubah data)
-- Mencari data FTQ berkategori Others/Other yang deskripsinya menyebut "reverse fuse" (atau "fuse terbalik"),
-- lalu menunjukkan Top problem 7 hari terakhir SEBELUM dan SESUDAH dipindahkan ke kategori baru "Reverse Fuse".
-- Pola pencarian ada di kolom rx_rf (regex, tidak peka huruf besar/kecil). Salin pola yang sama ke 26b bila diubah.
-- ============================================================

-- 1) Berapa baris + total qty yang akan pindah
with p as (select '(reverse|reversed|terbalik|balik)\W*fuse|fuse\W*(reverse|reversed|terbalik|balik)' as rx_rf)
select count(*) as jumlah_baris, coalesce(sum(f.qty), 0) as total_qty
from public.ftq f, p
where lower(trim(f.problem)) in ('other', 'others') and f.description ~* p.rx_rf;

-- 2) Contoh baris yang akan pindah
with p as (select '(reverse|reversed|terbalik|balik)\W*fuse|fuse\W*(reverse|reversed|terbalik|balik)' as rx_rf)
select f.id, f.date, f.model, f.family, f.problem as kategori_sekarang, f.description, f.qty
from public.ftq f, p
where lower(trim(f.problem)) in ('other', 'others') and f.description ~* p.rx_rf
order by f.date desc
limit 200;

-- 3) Top problem 7 hari terakhir: SEKARANG vs SESUDAH dipindah
with p as (select '(reverse|reversed|terbalik|balik)\W*fuse|fuse\W*(reverse|reversed|terbalik|balik)' as rx_rf),
minggu as (
  select f.problem as sekarang,
         case when lower(trim(f.problem)) in ('other', 'others') and f.description ~* p.rx_rf then 'Reverse Fuse' else f.problem end as sesudah,
         f.qty
  from public.ftq f, p
  where f.date >= current_date - 6
)
select 'sekarang' as kondisi, sekarang as problem, sum(qty) as total_qty from minggu group by sekarang
union all
select 'sesudah',  sesudah, sum(qty) from minggu group by sesudah
order by kondisi desc, total_qty desc;
