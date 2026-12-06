-- ============================================================================
-- 006_hardening.sql — closes gaps found by tests/rpc-tests.sql
-- ============================================================================
set search_path = public, extensions;

-- Owners may edit caption/order/project of their photos, but never moderation
-- status or the stored file paths (otherwise they could self-approve or hijack files).
create or replace function public.guard_photo_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.status       := old.status;
    new.storage_path := old.storage_path;
    new.thumb_path   := old.thumb_path;
    new.artisan_id   := old.artisan_id;
  end if;
  return new;
end $$;
create trigger artisan_photos_guard_upd before update on public.artisan_photos
  for each row execute function public.guard_photo_update();

-- Stored media paths must live inside the artisan's own folder and be path-safe.
alter table public.artisan_photos
  add constraint artisan_photos_path_ck check (
    storage_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9_./-]+$' and thumb_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9_./-]+$'
    and storage_path !~ '\.\.' and thumb_path !~ '\.\.'
    and starts_with(storage_path, artisan_id::text || '/') and starts_with(thumb_path, artisan_id::text || '/'));

alter table public.artisans
  add constraint artisans_avatar_path_ck check (
    avatar_path is null or (avatar_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9_./-]+$' and avatar_path !~ '\.\.'
                            and starts_with(avatar_path, id::text || '/')));
