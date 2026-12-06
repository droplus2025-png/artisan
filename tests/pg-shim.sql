-- TEST-ONLY shim: emulates the bits of Supabase + PostGIS that the migrations need,
-- so SQL logic/RLS can be exercised on a plain PostgreSQL. NOT part of deployment.
create schema extensions; create schema auth; create schema storage;
create extension pg_trgm with schema extensions;
create extension pgcrypto with schema extensions;
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create type extensions.geometry as (x float8, y float8);
create type extensions.geography as (x float8, y float8);
create function extensions.st_makepoint(float8,float8) returns extensions.geometry language sql immutable as $$ select row($1,$2)::extensions.geometry $$;
create function extensions.st_setsrid(extensions.geometry,int) returns extensions.geometry language sql immutable as $$ select $1 $$;
create function extensions.geom2geog(extensions.geometry) returns extensions.geography language sql immutable as $$ select row(($1).x,($1).y)::extensions.geography $$;
create function extensions.geog2geom(extensions.geography) returns extensions.geometry language sql immutable as $$ select row(($1).x,($1).y)::extensions.geometry $$;
create cast (extensions.geometry as extensions.geography) with function extensions.geom2geog(extensions.geometry);
create cast (extensions.geography as extensions.geometry) with function extensions.geog2geom(extensions.geography);
create function extensions.st_x(extensions.geometry) returns float8 language sql immutable as $$ select ($1).x $$;
create function extensions.st_y(extensions.geometry) returns float8 language sql immutable as $$ select ($1).y $$;
create function extensions.st_distance(a extensions.geography, b extensions.geography) returns float8 language sql immutable as $$
  select 2*6371008.8*asin(sqrt(power(sin(radians(($2).y-($1).y)/2),2)+cos(radians(($1).y))*cos(radians(($2).y))*power(sin(radians(($2).x-($1).x)/2),2))) $$;
create function extensions.st_dwithin(a extensions.geography, b extensions.geography, m float8) returns boolean language sql immutable as $$ select extensions.st_distance($1,$2) <= $3 $$;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}', phone text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true),''),'anon') $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid default gen_random_uuid() primary key, bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;
grant usage on schema public, extensions, auth to anon, authenticated, service_role;
grant execute on all functions in schema extensions, auth to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
