-- ============================================================
-- 25a-ftq-reklasifikasi-cek.sql — PRATINJAU (aman, hanya membaca, tidak mengubah data)
-- Memeriksa data FTQ berkategori Others/Other yang deskripsinya menyebut "wrong cavity" atau "bent terminal".
-- Jalankan di Supabase SQL Editor, periksa hasilnya, baru jalankan 25b bila sudah sesuai.
-- Pola pencarian ada di baris "rx_wc" dan "rx_bt" (regex, tidak peka huruf besar/kecil). Ubah bila di data
-- Anda penulisannya berbeda, lalu SALIN pola yang sama ke 25b.
-- ============================================================

-- 1) Ringkasan: berapa baris + total qty yang akan pindah ke tiap kategori
with p as (
  select '(wrong|salah)\W*(cav|cavity)|(cav|cavity)\W*(wrong|salah)'                     as rx_wc,
         '(bent|bengkok|bend)\W*(term|terminal)|(term|terminal)\W*(bent|bengkok|bend)'  as rx_bt
)
select case
         when f.description ~* p.rx_wc and f.description ~* p.rx_bt then 'KONFLIK (cocok keduanya, TIDAK dipindah)'
         when f.description ~* p.rx_wc then 'Wrong Cavity'
         when f.description ~* p.rx_bt then 'Bent Terminal'
         else 'tetap Others'
       end as pindah_ke,
       count(*) as jumlah_baris, sum(f.qty) as total_qty
from public.ftq f, p
where lower(trim(f.problem)) in ('other', 'others')
group by 1
order by 1;

-- 2) Contoh baris yang akan pindah (periksa deskripsinya)
with p as (
  select '(wrong|salah)\W*(cav|cavity)|(cav|cavity)\W*(wrong|salah)'                     as rx_wc,
         '(bent|bengkok|bend)\W*(term|terminal)|(term|terminal)\W*(bent|bengkok|bend)'  as rx_bt
)
select f.id, f.date, f.model, f.family, f.problem as kategori_sekarang,
       case when f.description ~* p.rx_wc then 'Wrong Cavity' else 'Bent Terminal' end as pindah_ke,
       f.description, f.qty
from public.ftq f, p
where lower(trim(f.problem)) in ('other', 'others')
  and (f.description ~* p.rx_wc) <> (f.description ~* p.rx_bt)
order by pindah_ke, f.date desc
limit 200;

-- 3) Sisa Others (yang TIDAK pindah), dikelompokkan per deskripsi — cek apakah masih ada penulisan lain
--    yang seharusnya ikut pindah (mis. singkatan / salah ketik), lalu tambahkan ke pola di atas
with p as (
  select '(wrong|salah)\W*(cav|cavity)|(cav|cavity)\W*(wrong|salah)'                     as rx_wc,
         '(bent|bengkok|bend)\W*(term|terminal)|(term|terminal)\W*(bent|bengkok|bend)'  as rx_bt
)
select f.description, count(*) as jumlah_baris, sum(f.qty) as total_qty
from public.ftq f, p
where lower(trim(f.problem)) in ('other', 'others')
  and not (f.description ~* p.rx_wc) and not (f.description ~* p.rx_bt)
group by f.description
order by jumlah_baris desc
limit 100;
