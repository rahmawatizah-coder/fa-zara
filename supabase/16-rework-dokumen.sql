-- ============================================================
-- 16-rework-dokumen.sql — modul REWORK (catatan rework per dokumen)
-- Kolom mengikuti Excel rework: No. Doc, Date, Content Rework, Project, Family.
-- Jalankan di Supabase: SQL Editor -> New query -> tempel semua -> Run. Aman diulang.
-- Hak akses: semua boleh lihat; Admin & Engineering boleh tambah/ubah; hapus hanya Engineering.
-- ============================================================
create table if not exists public.rework (
  id         bigint generated always as identity primary key,
  "no"       text not null default '',          -- No. Doc, mis. 001/RF/01/05/2026
  date       date not null,
  content    text not null,
  project    text not null default '',          -- boleh lebih dari satu: "VF6, VF7"
  family     text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists rework_no_idx on public.rework ("no");
create index if not exists rework_date_idx on public.rework (date);

alter table public.rework enable row level security;
grant select on public.rework to anon, authenticated;
grant insert, update, delete on public.rework to authenticated;

drop policy if exists "semua boleh baca" on public.rework;
create policy "semua boleh baca" on public.rework for select to anon, authenticated using (true);
drop policy if exists "admin dan input boleh tambah" on public.rework;
create policy "admin dan input boleh tambah" on public.rework for insert to authenticated with check (public.my_role() in ('admin','input'));
drop policy if exists "admin dan input boleh ubah" on public.rework;
create policy "admin dan input boleh ubah" on public.rework for update to authenticated using (public.my_role() in ('admin','input')) with check (public.my_role() in ('admin','input'));
drop policy if exists "hanya engineering boleh hapus" on public.rework;
create policy "hanya engineering boleh hapus" on public.rework for delete to authenticated using (public.my_role() = 'input');

notify pgrst, 'reload schema';
