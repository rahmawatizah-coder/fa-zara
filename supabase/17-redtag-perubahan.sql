-- ============================================================
-- 17-redtag-perubahan.sql — Red Tag Terbaru juga terisi saat UPLOAD EXCEL mengubah data lama
-- Jalankan di Supabase: SQL Editor -> New query -> tempel semua -> Run. Aman diulang.
-- Perubahan pada Remarks, Qty, Qty Rework, atau Rework Plan (edit manual / upload Excel) -> masuk Red Tag Terbaru 2 hari.
-- Kolom "perubahan" = keterangan apa yang berubah (diisi oleh impor Excel; edit manual dikosongkan).
-- ============================================================
alter table public.redtag add column if not exists perubahan text;
alter table public.redtag add column if not exists remarks_updated_at timestamptz;

create or replace function public.redtag_touch_remarks() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    if new.remarks is distinct from old.remarks or new.qty is distinct from old.qty
       or new.qtyrework is distinct from old.qtyrework or new.reworkplan is distinct from old.reworkplan then
      new.remarks_updated_at := now();
      if new.perubahan is not distinct from old.perubahan then new.perubahan := null; end if;   -- edit manual: tanpa keterangan
    else
      new.remarks_updated_at := old.remarks_updated_at;
      new.perubahan := old.perubahan;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists redtag_touch_remarks on public.redtag;
create trigger redtag_touch_remarks before insert or update on public.redtag
  for each row execute function public.redtag_touch_remarks();

notify pgrst, 'reload schema';
