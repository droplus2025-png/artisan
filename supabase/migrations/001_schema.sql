-- ============================================================================
-- 001_schema.sql — Meknes Artisans Directory: core schema
-- Run order: 001 → 002 → 003 → 004 → 005 (Supabase SQL editor or `supabase db push`)
-- ============================================================================

create extension if not exists postgis with schema extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- Make extension types/operators resolvable in this migration
set search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- Normalise Moroccan phone numbers to E.164 (+212XXXXXXXXX). Returns null if invalid.
create or replace function public.normalize_phone(p text)
returns text language plpgsql immutable as $$
declare d text;
begin
  if p is null then return null; end if;
  d := regexp_replace(p, '[^0-9]', '', 'g');
  if d like '00212%' then d := substr(d, 6);
  elsif d like '212%' then d := substr(d, 4);
  elsif d like '0%' then d := substr(d, 2);
  end if;
  -- Moroccan national numbers are 9 digits starting with 5,6,7
  if d ~ '^[567][0-9]{8}$' then return '+212' || d; end if;
  return null;
end $$;

-- ---------------------------------------------------------------------------
-- Geography reference data (expandable to other cities)
-- ---------------------------------------------------------------------------
create table public.cities (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name_ar text not null,
  name_fr text not null,
  center geography(Point, 4326) not null,
  default_radius_m integer not null default 10000 check (default_radius_m between 500 and 100000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.neighborhoods (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities(id) on delete cascade,
  slug text not null,
  name_ar text not null,
  name_fr text not null,
  geog geography(Point, 4326) not null,
  radius_m integer not null default 1500 check (radius_m between 200 and 20000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (city_id, slug)
);
create index neighborhoods_geog_idx on public.neighborhoods using gist (geog);

-- Admin-editable configuration (ranking weights, review policy, ...). Public-readable: never put secrets here.
create table public.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- Private secrets (RLS enabled, no policies → only SECURITY DEFINER functions can read)
create table public.app_secrets (
  key text primary key,
  value text not null
);

-- ---------------------------------------------------------------------------
-- Users and admins
-- ---------------------------------------------------------------------------
create table public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  locale text not null default 'ar' check (locale in ('ar','fr')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('super','moderator')),
  created_at timestamptz not null default now()
);

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid());
$$;

create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid() and role = 'super');
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.users (id) values (new.id) on conflict do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Categories & specialties (admin-managed, fully dynamic)
-- ---------------------------------------------------------------------------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name_ar text not null,
  name_fr text not null,
  icon text,                       -- icon key used by the frontend icon set
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.specialties (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories(id) on delete cascade,
  slug text not null,
  name_ar text not null,
  name_fr text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (category_id, slug)
);
create index specialties_category_idx on public.specialties (category_id);

-- ---------------------------------------------------------------------------
-- Artisans
-- ---------------------------------------------------------------------------
create table public.artisans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  slug text not null unique,
  full_name text not null check (char_length(full_name) between 2 and 80),
  phone text not null check (phone ~ '^\+212[567][0-9]{8}$'),
  phone_verified boolean not null default false,
  whatsapp text check (whatsapp is null or whatsapp ~ '^\+212[567][0-9]{8}$'),
  bio text check (bio is null or char_length(bio) <= 1000),
  bio_alt text check (bio_alt is null or char_length(bio_alt) <= 1000),   -- optional translation
  bio_alt_lang text check (bio_alt_lang in ('ar','fr')),
  service_type text not null default 'fixed' check (service_type in ('fixed','mobile','both')),
  city_id uuid not null references public.cities(id),
  neighborhood_id uuid references public.neighborhoods(id) on delete set null,
  avatar_path text,
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','suspended','archived')),
  status_reason text,
  needs_review boolean not null default false,   -- set when an approved artisan edits identity/bio
  is_verified boolean not null default false,    -- admin-granted badge
  is_featured boolean not null default false,
  is_sponsored boolean not null default false,   -- reserved: UI must label sponsored cards
  rating_sum numeric(10,2) not null default 0,   -- sum of published review overall scores
  rating_count integer not null default 0,
  verified_review_count integer not null default 0,
  approved_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One live profile per phone number (prevents duplicates)
create unique index artisans_phone_unique on public.artisans (phone) where status <> 'archived';
create index artisans_status_idx on public.artisans (status);
create index artisans_user_idx on public.artisans (user_id);
create index artisans_neighborhood_idx on public.artisans (neighborhood_id);
create index artisans_name_trgm_idx on public.artisans using gin (lower(full_name) extensions.gin_trgm_ops);
create index artisans_recent_idx on public.artisans (approved_at desc) where status = 'approved';

create or replace function public.make_slug()
returns trigger language plpgsql as $$
declare base text;
begin
  if new.slug is null or new.slug = '' then
    base := trim(both '-' from regexp_replace(lower(new.full_name), '[^a-z0-9]+', '-', 'g'));
    if base = '' then base := 'artisan'; end if;
    new.slug := base || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
  end if;
  return new;
end $$;

create trigger artisans_slug before insert on public.artisans
  for each row execute function public.make_slug();
create trigger artisans_updated before update on public.artisans
  for each row execute function public.set_updated_at();

create table public.artisan_categories (
  artisan_id uuid not null references public.artisans(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  is_primary boolean not null default false,
  primary key (artisan_id, category_id)
);
create unique index artisan_one_primary_category on public.artisan_categories (artisan_id) where is_primary;
create index artisan_categories_cat_idx on public.artisan_categories (category_id);

create table public.artisan_specialties (
  artisan_id uuid not null references public.artisans(id) on delete cascade,
  specialty_id uuid not null references public.specialties(id) on delete cascade,
  primary key (artisan_id, specialty_id)
);
create index artisan_specialties_spec_idx on public.artisan_specialties (specialty_id);

-- Workshop / base point (kept separate from service coverage)
create table public.artisan_locations (
  id uuid primary key default gen_random_uuid(),
  artisan_id uuid not null unique references public.artisans(id) on delete cascade,
  geog geography(Point, 4326) not null,
  address_hint text check (address_hint is null or char_length(address_hint) <= 200),
  is_public_exact boolean not null default true, -- if false, UI shows an approximate area only
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index artisan_locations_geog_idx on public.artisan_locations using gist (geog);
create trigger artisan_locations_updated before update on public.artisan_locations
  for each row execute function public.set_updated_at();

-- Coverage for mobile artisans: a neighborhood and/or a radius around the base point
create table public.service_areas (
  id uuid primary key default gen_random_uuid(),
  artisan_id uuid not null references public.artisans(id) on delete cascade,
  neighborhood_id uuid references public.neighborhoods(id) on delete cascade,
  radius_m integer check (radius_m is null or radius_m between 500 and 50000),
  created_at timestamptz not null default now(),
  check ((neighborhood_id is not null) <> (radius_m is not null))
);
create unique index service_areas_nb_unique on public.service_areas (artisan_id, neighborhood_id) where neighborhood_id is not null;
create unique index service_areas_radius_unique on public.service_areas (artisan_id) where radius_m is not null;
create index service_areas_artisan_idx on public.service_areas (artisan_id);

-- ---------------------------------------------------------------------------
-- Portfolio
-- ---------------------------------------------------------------------------
create table public.artisan_projects (
  id uuid primary key default gen_random_uuid(),
  artisan_id uuid not null references public.artisans(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 100),
  description text check (description is null or char_length(description) <= 500),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index artisan_projects_artisan_idx on public.artisan_projects (artisan_id);
create trigger artisan_projects_updated before update on public.artisan_projects
  for each row execute function public.set_updated_at();

create table public.artisan_photos (
  id uuid primary key default gen_random_uuid(),
  artisan_id uuid not null references public.artisans(id) on delete cascade,
  project_id uuid references public.artisan_projects(id) on delete set null,
  storage_path text not null,
  thumb_path text not null,
  caption text check (caption is null or char_length(caption) <= 200),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index artisan_photos_artisan_idx on public.artisan_photos (artisan_id, status, sort_order);
create index artisan_photos_project_idx on public.artisan_photos (project_id);

create table public.social_links (
  id uuid primary key default gen_random_uuid(),
  artisan_id uuid not null references public.artisans(id) on delete cascade,
  platform text not null check (platform in ('facebook','instagram','tiktok','youtube','website')),
  url text not null check (url ~* '^https://[^\s]+$' and char_length(url) <= 300),
  status text not null default 'unverified' check (status in ('unverified','verified','flagged')),
  created_at timestamptz not null default now(),
  unique (artisan_id, url)
);
create index social_links_artisan_idx on public.social_links (artisan_id);

-- ---------------------------------------------------------------------------
-- Interaction verification, reviews
-- ---------------------------------------------------------------------------
-- A visitor creates a request and receives a 6-digit code. After the job, the artisan
-- confirms completion by entering that code. Only then can the code be used to post a VERIFIED review.
create table public.service_requests (
  id uuid primary key default gen_random_uuid(),
  artisan_id uuid not null references public.artisans(id) on delete cascade,
  code text not null check (code ~ '^[0-9]{6}$'),
  device_hash text not null,
  created_by uuid references auth.users(id) on delete set null,
  status text not null default 'open' check (status in ('open','completed','cancelled')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (artisan_id, code)
);
create index service_requests_artisan_idx on public.service_requests (artisan_id, status);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  artisan_id uuid not null references public.artisans(id) on delete cascade,
  service_request_id uuid unique references public.service_requests(id) on delete set null,
  author_name text check (author_name is null or char_length(author_name) <= 40),
  comment text check (comment is null or char_length(comment) <= 1000),
  overall numeric(3,2) not null check (overall between 1 and 5),
  verified boolean not null default false,
  status text not null default 'pending' check (status in ('pending','published','hidden')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index reviews_artisan_idx on public.reviews (artisan_id, status, created_at desc);
create trigger reviews_updated before update on public.reviews
  for each row execute function public.set_updated_at();

-- Device hash lives in a separate table so it is never exposed through public review reads
create table public.review_private (
  review_id uuid primary key references public.reviews(id) on delete cascade,
  device_hash text not null,
  created_at timestamptz not null default now()
);
create index review_private_device_idx on public.review_private (device_hash, created_at);

create table public.review_criteria (
  review_id uuid not null references public.reviews(id) on delete cascade,
  criterion text not null check (criterion in ('quality','punctuality','behavior','value')),
  score smallint not null check (score between 1 and 5),
  primary key (review_id, criterion)
);

-- ---------------------------------------------------------------------------
-- Favorites, reports, analytics
-- ---------------------------------------------------------------------------
create table public.favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  artisan_id uuid not null references public.artisans(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, artisan_id)
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('review','artisan','photo','link')),
  target_id uuid not null,
  reason text not null check (reason in ('spam','fake','offensive','wrong_info','other')),
  details text check (details is null or char_length(details) <= 500),
  reporter_hash text not null,
  status text not null default 'open' check (status in ('open','resolved','dismissed')),
  resolved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (target_type, target_id, reporter_hash)
);
create index reports_status_idx on public.reports (status, created_at desc);
create trigger reports_updated before update on public.reports
  for each row execute function public.set_updated_at();

-- Contact tracking: channel + artisan + timestamp only. No visitor data, no message content.
create table public.contact_events (
  id bigint generated always as identity primary key,
  artisan_id uuid not null references public.artisans(id) on delete cascade,
  channel text not null check (channel in ('call','whatsapp','directions','profile_view','social')),
  created_at timestamptz not null default now()
);
create index contact_events_artisan_idx on public.contact_events (artisan_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Rating aggregates (maintained by trigger from PUBLISHED reviews only)
-- ---------------------------------------------------------------------------
create or replace function public.refresh_artisan_rating(p_artisan uuid)
returns void language sql security definer set search_path = public as $$
  update public.artisans a set
    rating_sum = coalesce(s.sum, 0),
    rating_count = coalesce(s.cnt, 0),
    verified_review_count = coalesce(s.ver, 0)
  from (
    select coalesce(sum(overall), 0) as sum, count(*)::int as cnt,
           count(*) filter (where verified)::int as ver
    from public.reviews where artisan_id = p_artisan and status = 'published'
  ) s
  where a.id = p_artisan;
$$;

create or replace function public.reviews_aggregate_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_artisan_rating(old.artisan_id);
    return old;
  end if;
  perform public.refresh_artisan_rating(new.artisan_id);
  return new;
end $$;

create trigger reviews_aggregate
  after insert or update of status, overall or delete on public.reviews
  for each row execute function public.reviews_aggregate_trigger();

-- ---------------------------------------------------------------------------
-- Guard: non-admin owners cannot touch privileged columns
-- ---------------------------------------------------------------------------
create or replace function public.guard_artisan_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then
    return new;     -- service role / admin
  end if;
  new.user_id := old.user_id;
  new.slug := old.slug;
  new.status := old.status;
  new.status_reason := old.status_reason;
  new.is_verified := old.is_verified;
  new.is_featured := old.is_featured;
  new.is_sponsored := old.is_sponsored;
  new.rating_sum := old.rating_sum;
  new.rating_count := old.rating_count;
  new.verified_review_count := old.verified_review_count;
  new.approved_at := old.approved_at;
  new.deleted_at := old.deleted_at;
  new.phone_verified := old.phone_verified;
  new.needs_review := old.needs_review;
  new.phone := coalesce(public.normalize_phone(new.phone), old.phone);
  if new.whatsapp is not null then new.whatsapp := public.normalize_phone(new.whatsapp); end if;
  -- a changed phone is no longer verified and goes back to review
  if new.phone is distinct from old.phone then
    new.phone_verified := false;
    new.needs_review := true;
  end if;
  if old.status = 'approved' and (new.full_name is distinct from old.full_name
      or new.bio is distinct from old.bio) then
    new.needs_review := true;
  end if;
  return new;
end $$;

create trigger artisans_guard before update on public.artisans
  for each row execute function public.guard_artisan_update();

-- Photos / links submitted by owners always start unmoderated
create or replace function public.guard_photo_insert()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.status := 'pending';
  end if;
  return new;
end $$;
create trigger artisan_photos_guard before insert on public.artisan_photos
  for each row execute function public.guard_photo_insert();

create or replace function public.guard_link_write()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.status := 'unverified';
  end if;
  return new;
end $$;
create trigger social_links_guard before insert or update on public.social_links
  for each row execute function public.guard_link_write();
