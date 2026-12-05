-- ============================================================
-- 22-redtag-updated-by.sql — catat SIAPA yang memperbarui data Red Tag (Engineering / Admin)
-- Jalankan di Supabase: SQL Editor -> New query -> tempel semua -> Run. Aman diulang.
-- Dipakai dashboard Red Tag untuk membedakan warna baris yang diperbarui:
--   biru  = diperbarui Engineering (edit atau impor Excel)
--   ungu  = diperbarui Admin (edit)
-- Data lama (sebelum SQL ini) tidak punya catatan pengubah -> tampil biru.
-- ============================================================
alter table public.redtag add column if not exists updated_by text;
notify pgrst, 'reload schema';
