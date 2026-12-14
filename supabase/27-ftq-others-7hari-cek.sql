-- ============================================================
-- 27-ftq-others-7hari-cek.sql — PRATINJAU (hanya membaca): isi kategori Others dalam 7 hari terakhir
-- Untuk mencari apa saja yang menumpuk di Others, supaya bisa dibuatkan kategori sendiri
-- atau dipindah ke kategori yang sudah ada.
-- ============================================================

-- 1) Kelompok Others per kata awal deskripsi (7 hari terakhir), terbanyak dulu.
--    Kelompok besar di sini = kandidat kategori baru di dropdown.
select lower(regexp_replace(trim(split_part(trim(description), ' ', 1) || ' ' || split_part(trim(description), ' ', 2)), '[0-9,]+', '', 'g')) as kelompok,
       count(*) as jumlah_baris, sum(qty) as total_qty, min(description) as contoh_deskripsi
from public.ftq
where lower(trim(problem)) in ('other', 'others') and date >= current_date - 6
group by 1
order by total_qty desc
limit 40;

-- 2) Others yang sebenarnya cocok dengan kategori yang SUDAH ADA (kandidat dipindah, tanpa kategori baru)
select case
         when description ~* 'orientation'            then 'Orientation'
         when description ~* 'cross\W*wire'           then 'Cross Wire'
         when description ~* 'unseat'                 then 'Unseated'
         when description ~* '(missing|miss)\W'       then 'Missing'
         when description ~* 'dimension|long|short'   then 'Dimension'
         when description ~* 'damage|rusak|torn|crack' then 'Damage'
       end as kemungkinan_kategori,
       count(*) as jumlah_baris, sum(qty) as total_qty, min(description) as contoh_deskripsi
from public.ftq
where lower(trim(problem)) in ('other', 'others') and date >= current_date - 6
  and description ~* 'orientation|cross\W*wire|unseat|(missing|miss)\W|dimension|long|short|damage|rusak|torn|crack'
group by 1
order by total_qty desc;
