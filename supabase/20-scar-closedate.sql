-- ============================================================
-- 20-scar-closedate.sql — jalankan di Supabase: SQL Editor -> New query -> Run. Aman diulang.
-- Menambah kolom Close Date (tanggal SCAR ditutup) pada tabel SCAR. Data yang sudah ada TIDAK berubah (Close Date kosong).
-- ============================================================
alter table public.scar add column if not exists closedate date;
notify pgrst, 'reload schema';
