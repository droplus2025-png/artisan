-- ============================================================================
-- 003_rls.sql — Row Level Security on EVERY table
-- Principle: deny by default. Public reads only approved content. Owners manage their own rows.
-- Admins manage via is_admin()/is_super_admin(). Sensitive writes go through RPCs.
-- ============================================================================
set search_path = public, extensions;

alter table public.cities               enable row level security;
alter table public.neighborhoods        enable row level security;
alter table public.settings             enable row level security;
alter table public.app_secrets          enable row level security;   -- no policies: unreadable via API
alter table public.users                enable row level security;
alter table public.admin_users          enable row level security;
alter table public.categories           enable row level security;
alter table public.specialties          enable row level security;
alter table public.artisans             enable row level security;
alter table public.artisan_categories   enable row level security;
alter table public.artisan_specialties  enable row level security;
alter table public.artisan_locations    enable row level security;
alter table public.service_areas        enable row level security;
alter table public.artisan_projects     enable row level security;
alter table public.artisan_photos       enable row level security;
alter table public.social_links         enable row level security;
alter table public.service_requests     enable row level security;
alter table public.reviews              enable row level security;
alter table public.review_private       enable row level security;   -- no policies
alter table public.review_criteria      enable row level security;
alter table public.favorites            enable row level security;
alter table public.reports              enable row level security;
alter table public.contact_events       enable row level security;
alter table public.rate_events          enable row level security;   -- no policies

-- Helper: does the current user own this artisan?
create or replace function public.owns_artisan(p_artisan uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.artisans where id = p_artisan and user_id = auth.uid());
$$;

-- ---------------------------------------------------------------- reference data
create policy cities_read on public.cities for select using (is_active or public.is_admin());
create policy cities_admin on public.cities for all using (public.is_super_admin()) with check (public.is_super_admin());

create policy nb_read on public.neighborhoods for select using (is_active or public.is_admin());
create policy nb_admin on public.neighborhoods for all using (public.is_super_admin()) with check (public.is_super_admin());

create policy settings_read on public.settings for select using (true);
create policy settings_admin on public.settings for all using (public.is_super_admin()) with check (public.is_super_admin());

create policy categories_read on public.categories for select using (is_active or public.is_admin());
create policy categories_admin on public.categories for all using (public.is_super_admin()) with check (public.is_super_admin());

create policy specialties_read on public.specialties for select using (is_active or public.is_admin());
create policy specialties_admin on public.specialties for all using (public.is_super_admin()) with check (public.is_super_admin());

-- ---------------------------------------------------------------- users / admins
create policy users_self_read on public.users for select using (id = auth.uid() or public.is_admin());
create policy users_self_update on public.users for update using (id = auth.uid()) with check (id = auth.uid());

create policy admin_users_read on public.admin_users for select using (user_id = auth.uid() or public.is_super_admin());
create policy admin_users_write on public.admin_users for all using (public.is_super_admin()) with check (public.is_super_admin());

-- ---------------------------------------------------------------- artisans
-- Direct table reads expose approved rows (the search/profile RPCs are the main path).
create policy artisans_public_read on public.artisans for select
  using (status = 'approved' or user_id = auth.uid() or public.is_admin());
-- Owners update their own row; privileged columns are protected by the guard trigger.
create policy artisans_owner_update on public.artisans for update
  using (user_id = auth.uid() and status <> 'archived') with check (user_id = auth.uid());
create policy artisans_admin_all on public.artisans for all
  using (public.is_super_admin()) with check (public.is_super_admin());
-- No INSERT policy for owners: registration goes through register_artisan().

-- ---------------------------------------------------------------- artisan child tables
create policy ac_read on public.artisan_categories for select using (
  exists (select 1 from public.artisans a where a.id = artisan_id and (a.status = 'approved' or a.user_id = auth.uid())) or public.is_admin());
create policy ac_owner on public.artisan_categories for all
  using (public.owns_artisan(artisan_id)) with check (public.owns_artisan(artisan_id));
create policy ac_admin on public.artisan_categories for all using (public.is_super_admin()) with check (public.is_super_admin());

create policy as_read on public.artisan_specialties for select using (
  exists (select 1 from public.artisans a where a.id = artisan_id and (a.status = 'approved' or a.user_id = auth.uid())) or public.is_admin());
create policy as_owner on public.artisan_specialties for all
  using (public.owns_artisan(artisan_id)) with check (public.owns_artisan(artisan_id));
create policy as_admin on public.artisan_specialties for all using (public.is_super_admin()) with check (public.is_super_admin());

create policy loc_read on public.artisan_locations for select using (
  public.owns_artisan(artisan_id) or public.is_admin());   -- public access only via RPC (respects is_public_exact)
create policy loc_owner on public.artisan_locations for all
  using (public.owns_artisan(artisan_id)) with check (public.owns_artisan(artisan_id));
create policy loc_admin on public.artisan_locations for all using (public.is_super_admin()) with check (public.is_super_admin());

create policy sa_read on public.service_areas for select using (
  exists (select 1 from public.artisans a where a.id = artisan_id and (a.status = 'approved' or a.user_id = auth.uid())) or public.is_admin());
create policy sa_owner on public.service_areas for all
  using (public.owns_artisan(artisan_id)) with check (public.owns_artisan(artisan_id));
create policy sa_admin on public.service_areas for all using (public.is_super_admin()) with check (public.is_super_admin());

create policy proj_read on public.artisan_projects for select using (
  exists (select 1 from public.artisans a where a.id = artisan_id and (a.status = 'approved' or a.user_id = auth.uid())) or public.is_admin());
create policy proj_owner on public.artisan_projects for all
  using (public.owns_artisan(artisan_id)) with check (public.owns_artisan(artisan_id));
create policy proj_admin on public.artisan_projects for all using (public.is_super_admin()) with check (public.is_super_admin());

create policy photo_read on public.artisan_photos for select using (
  (status = 'approved' and exists (select 1 from public.artisans a where a.id = artisan_id and a.status = 'approved'))
  or public.owns_artisan(artisan_id) or public.is_admin());
create policy photo_owner_ins on public.artisan_photos for insert with check (public.owns_artisan(artisan_id));
create policy photo_owner_upd on public.artisan_photos for update
  using (public.owns_artisan(artisan_id)) with check (public.owns_artisan(artisan_id));
create policy photo_owner_del on public.artisan_photos for delete using (public.owns_artisan(artisan_id));
create policy photo_admin on public.artisan_photos for all using (public.is_admin()) with check (public.is_admin());

create policy links_read on public.social_links for select using (
  (status <> 'flagged' and exists (select 1 from public.artisans a where a.id = artisan_id and a.status = 'approved'))
  or public.owns_artisan(artisan_id) or public.is_admin());
create policy links_owner on public.social_links for all
  using (public.owns_artisan(artisan_id)) with check (public.owns_artisan(artisan_id) and public._valid_social_url(platform, url));
create policy links_admin on public.social_links for all using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------- reviews & requests
create policy reviews_read on public.reviews for select using (
  (status = 'published' and exists (select 1 from public.artisans a where a.id = artisan_id and a.status = 'approved'))
  or public.is_admin());
create policy reviews_admin on public.reviews for update using (public.is_admin()) with check (public.is_admin());
create policy reviews_admin_del on public.reviews for delete using (public.is_super_admin());
-- No insert policy: reviews only via submit_review().

create policy rc_read on public.review_criteria for select using (
  exists (select 1 from public.reviews r where r.id = review_id
          and ((r.status = 'published') or public.is_admin())));

create policy sr_owner_read on public.service_requests for select using (public.owns_artisan(artisan_id) or public.is_admin());
-- All writes through RPCs.

-- ---------------------------------------------------------------- favorites / reports / analytics
create policy fav_own on public.favorites for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy reports_admin_read on public.reports for select using (public.is_admin());
create policy reports_admin_update on public.reports for update using (public.is_admin()) with check (public.is_admin());
-- Inserts only via submit_report().

create policy events_owner_read on public.contact_events for select using (public.owns_artisan(artisan_id) or public.is_admin());

-- ---------------------------------------------------------------- privilege hardening
-- Strip default table grants from API roles, then grant exactly what policies need.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant select on public.cities, public.neighborhoods, public.settings, public.categories, public.specialties to anon, authenticated;
grant select on public.artisans, public.artisan_categories, public.artisan_specialties, public.service_areas,
               public.artisan_projects, public.artisan_photos, public.social_links, public.reviews, public.review_criteria to anon, authenticated;
-- Phone numbers are public by design (the product's purpose), so artisans select is open to approved rows.

grant select, update on public.users to authenticated;
grant select on public.admin_users to authenticated;
grant insert, update, delete on public.admin_users to authenticated;                    -- gated by RLS (super only)
grant insert, update, delete on public.cities, public.neighborhoods, public.settings,
                              public.categories, public.specialties to authenticated;  -- gated by RLS (super only)
grant update, delete on public.artisans to authenticated;                                -- gated by RLS + guard trigger
grant insert, update, delete on public.artisan_categories, public.artisan_specialties, public.artisan_locations,
                              public.service_areas, public.artisan_projects, public.social_links to authenticated;
grant select on public.artisan_locations to authenticated;
grant insert, update, delete on public.artisan_photos to authenticated;
grant update, delete on public.reviews to authenticated;
grant select on public.service_requests, public.contact_events to authenticated;
grant select, insert, delete on public.favorites to authenticated;
grant select, update on public.reports to authenticated;
