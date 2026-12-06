-- ============================================================================
-- 004_storage.sql — Storage bucket `artisan-media`
-- Public read (images are shown on public profiles). Writes restricted to the owner's own folder:
--   <artisan_id>/<filename>
-- Server-side limits: 2 MB per object, JPEG/PNG/WebP only. The client compresses before upload.
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('artisan-media', 'artisan-media', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- No anonymous SELECT policy on purpose: files of a PUBLIC bucket are served by URL without one,
-- while listing/enumerating the bucket (which would reveal not-yet-approved photos) is limited to owners/admins.
create policy "media_owner_read" on storage.objects for select to authenticated
  using (bucket_id = 'artisan-media' and (public.owns_artisan(((storage.foldername(name))[1])::uuid) or public.is_admin()));

create policy "media_owner_insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'artisan-media'
    and public.owns_artisan(((storage.foldername(name))[1])::uuid)
  );

create policy "media_owner_update" on storage.objects for update to authenticated
  using (bucket_id = 'artisan-media' and public.owns_artisan(((storage.foldername(name))[1])::uuid));

create policy "media_owner_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'artisan-media' and (public.owns_artisan(((storage.foldername(name))[1])::uuid) or public.is_admin()));
