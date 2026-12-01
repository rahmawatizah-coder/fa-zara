-- ============================================================
-- 19-offline-defect.sql — pendukung Input Defect offline (antrean di tablet)
-- Jalankan di Supabase: SQL Editor -> New query -> tempel semua -> Run. Aman diulang.
-- (jalankan setelah 18-input-defect.sql)
--
-- client_id = ID unik yang dibuat tablet untuk tiap defect. Bila sinyal putus saat pengiriman dan tablet
-- mengirim ulang, database menolak yang kedua (unique) sehingga data tidak dobel.
-- Baris lama (impor Excel / input form biasa) client_id-nya kosong (NULL) dan tidak terpengaruh.
-- ============================================================
alter table public.ftq add column if not exists client_id text;
create unique index if not exists ftq_client_id_uidx on public.ftq (client_id);
notify pgrst, 'reload schema';
