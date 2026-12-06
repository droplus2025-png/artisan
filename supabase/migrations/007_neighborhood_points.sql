-- ============================================================================
-- 007_neighborhood_points.sql — readable coordinates for neighborhoods
-- PostgREST returns geography as hex EWKB, so expose lat/lng through functions.
-- ============================================================================
set search_path = public, extensions;

create or replace function public.neighborhood_points()
returns table (id uuid, lat double precision, lng double precision)
language sql stable set search_path = public, extensions as $$
  select n.id, ST_Y(n.geog::geometry), ST_X(n.geog::geometry) from public.neighborhoods n where n.is_active
$$;
grant execute on function public.neighborhood_points() to anon, authenticated;

-- Super-admin only: create/update a neighborhood with coordinates.
create or replace function public.admin_upsert_neighborhood(
  p_id uuid, p_slug text, p_name_ar text, p_name_fr text, p_lat double precision, p_lng double precision,
  p_radius_m integer default 1500, p_is_active boolean default true
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid;
begin
  if not public.is_super_admin() then raise exception 'forbidden'; end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'invalid_location';
  end if;
  if p_slug !~ '^[a-z0-9-]{2,60}$' or coalesce(trim(p_name_ar), '') = '' or coalesce(trim(p_name_fr), '') = '' then
    raise exception 'invalid_input';
  end if;
  if p_id is null then
    insert into public.neighborhoods (city_id, slug, name_ar, name_fr, geog, radius_m, is_active)
    values ((select id from public.cities order by created_at limit 1), p_slug, trim(p_name_ar), trim(p_name_fr),
            ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography, greatest(coalesce(p_radius_m, 1500), 200), p_is_active)
    returning id into v_id;
  else
    update public.neighborhoods set slug = p_slug, name_ar = trim(p_name_ar), name_fr = trim(p_name_fr),
           geog = ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
           radius_m = greatest(coalesce(p_radius_m, 1500), 200), is_active = p_is_active
     where id = p_id returning id into v_id;
  end if;
  return v_id;
end $$;
revoke all on function public.admin_upsert_neighborhood(uuid, text, text, text, double precision, double precision, integer, boolean) from public, anon;
grant execute on function public.admin_upsert_neighborhood(uuid, text, text, text, double precision, double precision, integer, boolean) to authenticated;
