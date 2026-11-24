-- ============================================================
-- 15-ftq-rework.sql — Rework untuk defect FTQ
-- Setiap defect FTQ boleh punya beberapa catatan rework: tanggal rework, jumlah (qty), dan siapa yang rework.
-- Jumlah rework per defect tidak boleh melebihi Qty Defect-nya (dijaga database).
-- Jalankan di Supabase: SQL Editor -> New query -> tempel semua -> Run. Aman diulang.
-- Hak akses: semua boleh lihat; Admin & Engineering boleh tambah/ubah; hapus hanya Engineering.
-- ============================================================
create table if not exists public.ftq_rework (
  id         bigint generated always as identity primary key,
  ftq_id     bigint not null references public.ftq(id) on delete cascade,
  date       date   not null,
  qty        integer not null check (qty > 0),
  nama       text   not null,
  catatan    text   not null default '',
  created_at timestamptz not null default now()
);
create index if not exists ftq_rework_ftq_id_idx on public.ftq_rework (ftq_id);

-- Jumlah rework satu defect tidak boleh melebihi Qty Defect
create or replace function public.ftq_rework_cek() returns trigger
language plpgsql as $$
declare dq integer; sdh integer;
begin
  select qty into dq from public.ftq where id = new.ftq_id;
  select coalesce(sum(qty), 0) into sdh from public.ftq_rework where ftq_id = new.ftq_id and id is distinct from new.id;
  if sdh + new.qty > dq then
    raise exception 'Qty rework melebihi sisa defect (qty defect %, sudah rework %)', dq, sdh;
  end if;
  return new;
end $$;
drop trigger if exists ftq_rework_cek on public.ftq_rework;
create trigger ftq_rework_cek before insert or update on public.ftq_rework
  for each row execute function public.ftq_rework_cek();

alter table public.ftq_rework enable row level security;
grant select on public.ftq_rework to anon, authenticated;
grant insert, update, delete on public.ftq_rework to authenticated;

drop policy if exists "semua boleh baca" on public.ftq_rework;
create policy "semua boleh baca" on public.ftq_rework for select to anon, authenticated using (true);
drop policy if exists "admin dan input boleh tambah" on public.ftq_rework;
create policy "admin dan input boleh tambah" on public.ftq_rework for insert to authenticated with check (public.my_role() in ('admin','input'));
drop policy if exists "admin dan input boleh ubah" on public.ftq_rework;
create policy "admin dan input boleh ubah" on public.ftq_rework for update to authenticated using (public.my_role() in ('admin','input')) with check (public.my_role() in ('admin','input'));
drop policy if exists "hanya engineering boleh hapus" on public.ftq_rework;
create policy "hanya engineering boleh hapus" on public.ftq_rework for delete to authenticated using (public.my_role() = 'input');

notify pgrst, 'reload schema';
