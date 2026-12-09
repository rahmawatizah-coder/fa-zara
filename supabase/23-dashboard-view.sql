-- ============================================================
-- 23-dashboard-view.sql — pengaturan TAMPILAN dashboard yang dibagikan ke SEMUA role
-- Jalankan di Supabase: SQL Editor -> New query -> tempel semua -> Run. Aman diulang.
-- Satu baris per menu (ftq / scar / rt / rw) berisi:
--   hidden    = id baris yang disembunyikan lewat tombol "Hapus Data" (database TIDAK dihapus)
--   max_day   = batas defect per hari per Model+Family (FTQ), kosong = tanpa batas
--   only_keys = daftar yang ditampilkan dari "Tampilkan dari File" (kosong = semua)
-- Semua akun terdaftar BOLEH MEMBACA, hanya Engineering (role 'input') yang boleh MENGUBAH,
-- sehingga setiap login mengikuti pengaturan Engineering.
-- ============================================================
create table if not exists public.dashboard_view (
  module     text primary key,
  hidden     jsonb not null default '[]'::jsonb,
  max_day    integer,
  only_keys  jsonb,
  updated_by text,
  updated_at timestamptz not null default now()
);

alter table public.dashboard_view enable row level security;
revoke all on public.dashboard_view from anon;
revoke all on public.dashboard_view from authenticated;
grant select, insert, update on public.dashboard_view to authenticated;

drop policy if exists "akun terdaftar boleh baca tampilan" on public.dashboard_view;
drop policy if exists "hanya engineering tambah tampilan" on public.dashboard_view;
drop policy if exists "hanya engineering ubah tampilan"   on public.dashboard_view;
create policy "akun terdaftar boleh baca tampilan" on public.dashboard_view
  for select to authenticated using (public.my_role() is not null);
create policy "hanya engineering tambah tampilan" on public.dashboard_view
  for insert to authenticated with check (public.my_role() = 'input');
create policy "hanya engineering ubah tampilan" on public.dashboard_view
  for update to authenticated using (public.my_role() = 'input') with check (public.my_role() = 'input');

notify pgrst, 'reload schema';
