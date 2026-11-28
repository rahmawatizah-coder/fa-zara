-- ============================================================
-- 18-input-defect.sql — izin menu "Input Defect" (operator & supervisor boleh menambah baris FTQ)
-- Jalankan di Supabase: SQL Editor -> New query -> tempel semua -> Run. Aman diulang.
--
-- Hasilnya (tabel ftq):
--   * Role "other" (operator)  : boleh TAMBAH defect, tetapi root cause & corrective action harus kosong.
--   * Role "supervisor"        : boleh TAMBAH defect, termasuk root cause & corrective action.
--   * Admin & Engineering      : tidak berubah (policy lama).
--   * Tidak ada yang bisa mengubah/menghapus lewat menu ini (update/delete tetap seperti sebelumnya).
-- Kolom owner (sudah ada) dipakai menyimpan nama penginput.
-- ============================================================

drop policy if exists "operator dan spv boleh tambah defect" on public.ftq;
create policy "operator dan spv boleh tambah defect" on public.ftq
  for insert to authenticated
  with check (
    ( public.my_role() = 'other' and coalesce(root, '') = '' and coalesce(action, '') = '' )
    or public.my_role() = 'supervisor'
  );

-- Menu Input Defect membaca master part (Red Tag) dan tabel redtag; keduanya sudah boleh dibaca semua akun ber-role.
-- (14-master-part.sql dan 6-keamanan.sql). Tidak ada perubahan di sini.

notify pgrst, 'reload schema';

-- Cek (opsional): select policyname, cmd from pg_policies where schemaname='public' and tablename='ftq' order by 1;
