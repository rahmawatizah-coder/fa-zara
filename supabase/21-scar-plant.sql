-- ============================================================
-- 21-scar-plant.sql — tambah kolom Plant di tabel SCAR
-- Jalankan di Supabase: SQL Editor -> New query -> tempel semua -> Run. Aman diulang.
-- Data lama: kolom Plant kosong (tampil "Belum diisi" di grafik) sampai diisi lewat Edit atau impor Excel dengan kolom "Plant".
-- ============================================================
alter table public.scar add column if not exists plant text;
notify pgrst, 'reload schema';
