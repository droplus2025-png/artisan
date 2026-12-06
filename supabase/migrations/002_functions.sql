-- ============================================================================
-- 002_functions.sql — server-side business logic (RPC)
-- All public RPCs validate their inputs. Anonymous visitors can call the read/
-- review/report RPCs; privileged RPCs check is_admin()/ownership explicitly.
-- ============================================================================
set search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- Rate limiting + device hashing (no personal data: salted hash of a random client token)
-- ---------------------------------------------------------------------------
create table public.rate_events (
  id bigint generated always as identity primary key,
  subject_hash text not null,
  action text not null,
  created_at timestamptz not null default now()
);
create index rate_events_lookup_idx on public.rate_events (subject_hash, action, created_at desc);

create or replace function public._hash_subject(p_value text)
returns text language plpgsql stable security definer set search_path = public, extensions as $$
declare v_salt text;
begin
  select value into v_salt from public.app_secrets where key = 'device_salt';
  return encode(extensions.digest(coalesce(p_value, '') || coalesce(v_salt, ''), 'sha256'), 'hex');
end $$;

create or replace function public._rate_check(p_hash text, p_action text, p_max integer, p_window interval)
returns void language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  if random() < 0.02 then
    delete from public.rate_events where created_at < now() - interval '3 days';
  end if;
  select count(*) into v_count from public.rate_events
   where subject_hash = p_hash and action = p_action and created_at > now() - p_window;
  if v_count >= p_max then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  insert into public.rate_events (subject_hash, action) values (p_hash, p_action);
end $$;

create or replace function public._valid_social_url(p_platform text, p_url text)
returns boolean language sql immutable as $$
  select case p_platform
    when 'facebook'  then p_url ~* '^https://([a-z0-9-]+\.)*(facebook\.com|fb\.com|fb\.me)(/|$)'
    when 'instagram' then p_url ~* '^https://([a-z0-9-]+\.)*instagram\.com(/|$)'
    when 'tiktok'    then p_url ~* '^https://([a-z0-9-]+\.)*tiktok\.com(/|$)'
    when 'youtube'   then p_url ~* '^https://([a-z0-9-]+\.)*(youtube\.com|youtu\.be)(/|$)'
    when 'website'   then p_url ~* '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9-]+)+(/[^\s]*)?$'
    else false end
    and char_length(p_url) <= 300 and p_url !~ '[\s<>"'']';
$$;

-- ---------------------------------------------------------------------------
-- Nearby search
-- ---------------------------------------------------------------------------
create or replace function public.search_artisans(
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_m integer default null,
  p_category uuid default null,
  p_specialty uuid default null,
  p_neighborhood uuid default null,
  p_min_rating numeric default 0,
  p_service_type text default null,
  p_sort text default 'relevance',
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  id uuid, slug text, full_name text, avatar_path text, phone text, whatsapp text,
  service_type text, neighborhood_id uuid, neighborhood_name_ar text, neighborhood_name_fr text,
  category_id uuid, category_name_ar text, category_name_fr text,
  specialties jsonb, distance_m integer, has_origin boolean,
  rating_avg numeric, rating_count integer, verified_review_count integer,
  is_verified boolean, is_featured boolean, is_sponsored boolean,
  lat double precision, lng double precision, photos jsonb, score numeric, total_count bigint
)
language plpgsql stable security definer set search_path = public, extensions as $$
#variable_conflict use_column
declare
  v_city public.cities%rowtype;
  v_rank jsonb;
  v_origin geography;
  v_has boolean := false;
  v_radius integer;
  w_d numeric; w_r numeric; w_n numeric; w_c numeric; w_v numeric; w_f numeric;
  pm numeric; pc numeric;
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 30));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
begin
  select * into v_city from public.cities where is_active order by created_at limit 1;
  if not found then raise exception 'no_active_city'; end if;

  select value into v_rank from public.settings where key = 'ranking';
  v_rank := coalesce(v_rank, '{}'::jsonb);
  w_d := coalesce((v_rank->>'distance')::numeric, 0.35);
  w_r := coalesce((v_rank->>'rating')::numeric, 0.25);
  w_n := coalesce((v_rank->>'volume')::numeric, 0.10);
  w_c := coalesce((v_rank->>'completeness')::numeric, 0.10);
  w_v := coalesce((v_rank->>'verified')::numeric, 0.10);
  w_f := coalesce((v_rank->>'featured')::numeric, 0.10);
  pm  := coalesce((v_rank->>'prior_mean')::numeric, 3.5);
  pc  := coalesce((v_rank->>'prior_weight')::numeric, 5);

  if p_lat is not null and p_lng is not null
     and p_lat between -90 and 90 and p_lng between -180 and 180 then
    v_origin := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography;
    v_has := true;
  else
    v_origin := v_city.center;
  end if;
  v_radius := greatest(500, least(coalesce(p_radius_m, v_city.default_radius_m), 50000));

  return query
  with base as (
    select
      a.id as aid, a.slug as aslug, a.full_name as aname, a.avatar_path as aavatar,
      a.phone as aphone, a.whatsapp as awhats, a.service_type as astype,
      a.neighborhood_id as anb, nb.name_ar as nb_ar, nb.name_fr as nb_fr,
      cat.id as cid, cat.name_ar as cat_ar, cat.name_fr as cat_fr,
      ST_Distance(l.geog, v_origin)::integer as d,
      a.rating_sum as rsum, a.rating_count as rcount, a.verified_review_count as vcount,
      a.is_verified as isv, a.is_featured as isf, a.is_sponsored as iss, a.approved_at as appr,
      case when l.is_public_exact then ST_Y(l.geog::geometry) else round(ST_Y(l.geog::geometry)::numeric, 3)::double precision end as alat,
      case when l.is_public_exact then ST_X(l.geog::geometry) else round(ST_X(l.geog::geometry)::numeric, 3)::double precision end as alng,
      (
        (case when a.avatar_path is not null then 1 else 0 end)
        + (case when char_length(coalesce(a.bio, '')) >= 40 then 1 else 0 end)
        + (case when exists (select 1 from public.artisan_photos ph where ph.artisan_id = a.id and ph.status = 'approved') then 1 else 0 end)
        + (case when exists (select 1 from public.social_links sl where sl.artisan_id = a.id and sl.status <> 'flagged') then 1 else 0 end)
        + (case when exists (select 1 from public.artisan_specialties sp where sp.artisan_id = a.id) then 1 else 0 end)
      )::numeric / 5 as comp
    from public.artisans a
    join public.artisan_locations l on l.artisan_id = a.id
    left join public.neighborhoods nb on nb.id = a.neighborhood_id
    left join public.artisan_categories ac on ac.artisan_id = a.id and ac.is_primary
    left join public.categories cat on cat.id = ac.category_id
    where a.status = 'approved'
      and (
        (a.service_type in ('fixed', 'both') and ST_DWithin(l.geog, v_origin, v_radius))
        or (a.service_type in ('mobile', 'both') and (
              exists (select 1 from public.service_areas sa
                      where sa.artisan_id = a.id and sa.radius_m is not null
                        and ST_DWithin(l.geog, v_origin, sa.radius_m))
              or exists (select 1 from public.service_areas sa
                         join public.neighborhoods sn on sn.id = sa.neighborhood_id
                         where sa.artisan_id = a.id and ST_DWithin(sn.geog, v_origin, sn.radius_m))
              or (a.service_type = 'mobile' and ST_DWithin(l.geog, v_origin, v_radius))
        ))
      )
      and (p_category is null or exists (select 1 from public.artisan_categories x
                                         where x.artisan_id = a.id and x.category_id = p_category))
      and (p_specialty is null or exists (select 1 from public.artisan_specialties x
                                          where x.artisan_id = a.id and x.specialty_id = p_specialty))
      and (p_neighborhood is null or a.neighborhood_id = p_neighborhood
           or exists (select 1 from public.service_areas x
                      where x.artisan_id = a.id and x.neighborhood_id = p_neighborhood))
      and (p_service_type is null
           or (p_service_type = 'fixed'  and a.service_type in ('fixed', 'both'))
           or (p_service_type = 'mobile' and a.service_type in ('mobile', 'both'))
           or (p_service_type = 'both'   and a.service_type = 'both'))
      and (coalesce(p_min_rating, 0) <= 0
           or (a.rating_count > 0 and a.rating_sum / a.rating_count >= p_min_rating))
  ),
  scored as (
    select b.*,
      (pc * pm + b.rsum) / (pc + b.rcount) as bayes,
      (
        w_d * (case when v_has then 1 - least(b.d::numeric / v_radius, 1) else 0 end)
        + w_r * (((pc * pm + b.rsum) / (pc + b.rcount)) - 1) / 4
        + w_n * least(ln(1 + b.vcount + 0.5 * (b.rcount - b.vcount)) / ln(51::numeric), 1)
        + w_c * b.comp
        + w_v * (case when b.isv then 1 else 0 end)
        + w_f * (case when b.isf then 1 else 0 end)
      ) as sc
    from base b
  )
  select
    s.aid, s.aslug, s.aname, s.aavatar, s.aphone, s.awhats, s.astype,
    s.anb, s.nb_ar, s.nb_fr, s.cid, s.cat_ar, s.cat_fr,
    (select coalesce(jsonb_agg(jsonb_build_object('ar', sp.name_ar, 'fr', sp.name_fr) order by sp.sort_order), '[]'::jsonb)
       from (select y.name_ar, y.name_fr, y.sort_order
               from public.artisan_specialties x
               join public.specialties y on y.id = x.specialty_id
              where x.artisan_id = s.aid and y.is_active
              order by y.sort_order limit 3) sp),
    s.d, v_has,
    case when s.rcount > 0 then round(s.rsum / s.rcount, 2) end,
    s.rcount, s.vcount, s.isv, s.isf, s.iss, s.alat, s.alng,
    (select coalesce(jsonb_agg(ph.thumb_path), '[]'::jsonb)
       from (select p.thumb_path from public.artisan_photos p
              where p.artisan_id = s.aid and p.status = 'approved'
              order by p.sort_order, p.created_at limit 3) ph),
    round(s.sc, 4),
    count(*) over ()
  from scored s
  order by
    case when p_sort = 'nearest'  then s.d end asc nulls last,
    case when p_sort = 'rated'    then s.bayes end desc nulls last,
    case when p_sort = 'reviewed' then s.rcount end desc nulls last,
    case when p_sort = 'recent'   then extract(epoch from s.appr) end desc nulls last,
    s.sc desc, s.aid
  limit v_limit offset v_offset;
end $$;

-- ---------------------------------------------------------------------------
-- Public profile (single round-trip)
-- ---------------------------------------------------------------------------
create or replace function public.get_artisan_profile(p_slug text)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_a public.artisans%rowtype;
  v_loc public.artisan_locations%rowtype;
  v_out jsonb;
begin
  select * into v_a from public.artisans where slug = p_slug;
  if not found then return null; end if;
  if v_a.status <> 'approved' and not (v_a.user_id is not null and v_a.user_id = auth.uid()) and not public.is_admin() then
    return null;
  end if;
  select * into v_loc from public.artisan_locations where artisan_id = v_a.id;

  v_out := jsonb_build_object(
    'id', v_a.id, 'slug', v_a.slug, 'full_name', v_a.full_name, 'phone', v_a.phone, 'whatsapp', v_a.whatsapp,
    'bio', v_a.bio, 'bio_alt', v_a.bio_alt, 'bio_alt_lang', v_a.bio_alt_lang,
    'service_type', v_a.service_type, 'avatar_path', v_a.avatar_path, 'status', v_a.status,
    'is_verified', v_a.is_verified, 'is_featured', v_a.is_featured, 'is_sponsored', v_a.is_sponsored,
    'phone_verified', v_a.phone_verified, 'approved_at', v_a.approved_at,
    'rating_avg', case when v_a.rating_count > 0 then round(v_a.rating_sum / v_a.rating_count, 2) end,
    'rating_count', v_a.rating_count, 'verified_review_count', v_a.verified_review_count,
    'address_hint', v_loc.address_hint,
    'lat', case when v_loc.id is null then null when v_loc.is_public_exact then ST_Y(v_loc.geog::geometry)
                else round(ST_Y(v_loc.geog::geometry)::numeric, 3) end,
    'lng', case when v_loc.id is null then null when v_loc.is_public_exact then ST_X(v_loc.geog::geometry)
                else round(ST_X(v_loc.geog::geometry)::numeric, 3) end,
    'exact_location', coalesce(v_loc.is_public_exact, false),
    'neighborhood', (select jsonb_build_object('id', n.id, 'name_ar', n.name_ar, 'name_fr', n.name_fr)
                       from public.neighborhoods n where n.id = v_a.neighborhood_id),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'slug', c.slug, 'name_ar', c.name_ar,
                          'name_fr', c.name_fr, 'is_primary', ac.is_primary) order by ac.is_primary desc, c.sort_order), '[]'::jsonb)
                     from public.artisan_categories ac join public.categories c on c.id = ac.category_id
                    where ac.artisan_id = v_a.id),
    'specialties', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name_ar', s.name_ar, 'name_fr', s.name_fr)
                          order by s.sort_order), '[]'::jsonb)
                      from public.artisan_specialties x join public.specialties s on s.id = x.specialty_id
                     where x.artisan_id = v_a.id),
    'service_areas', (select coalesce(jsonb_agg(jsonb_build_object('neighborhood_id', sa.neighborhood_id,
                          'name_ar', n.name_ar, 'name_fr', n.name_fr, 'radius_m', sa.radius_m)), '[]'::jsonb)
                        from public.service_areas sa left join public.neighborhoods n on n.id = sa.neighborhood_id
                       where sa.artisan_id = v_a.id),
    'links', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'platform', l.platform, 'url', l.url, 'status', l.status)
                        order by l.created_at), '[]'::jsonb)
                from public.social_links l where l.artisan_id = v_a.id and l.status <> 'flagged'),
    'projects', (select coalesce(jsonb_agg(pr.obj order by pr.so, pr.ca), '[]'::jsonb) from (
                   select p.sort_order as so, p.created_at as ca,
                          jsonb_build_object('id', p.id, 'title', p.title, 'description', p.description,
                            'photos', (select coalesce(jsonb_agg(jsonb_build_object('id', ph.id, 'path', ph.storage_path,
                                         'thumb', ph.thumb_path, 'caption', ph.caption) order by ph.sort_order, ph.created_at), '[]'::jsonb)
                                         from public.artisan_photos ph
                                        where ph.project_id = p.id and ph.status = 'approved')) as obj
                     from public.artisan_projects p where p.artisan_id = v_a.id) pr),
    'photos', (select coalesce(jsonb_agg(jsonb_build_object('id', ph.id, 'path', ph.storage_path, 'thumb', ph.thumb_path,
                      'caption', ph.caption) order by ph.sort_order, ph.created_at), '[]'::jsonb)
                 from public.artisan_photos ph
                where ph.artisan_id = v_a.id and ph.project_id is null and ph.status = 'approved'),
    'criteria_avg', (select coalesce(jsonb_object_agg(q.criterion, q.avg), '{}'::jsonb) from (
                       select rc.criterion, round(avg(rc.score)::numeric, 2) as avg
                         from public.review_criteria rc join public.reviews r on r.id = rc.review_id
                        where r.artisan_id = v_a.id and r.status = 'published'
                        group by rc.criterion) q),
    'reviews', (select coalesce(jsonb_agg(rv.obj order by rv.ver desc, rv.ca desc), '[]'::jsonb) from (
                  select r.verified as ver, r.created_at as ca,
                         jsonb_build_object('id', r.id, 'author_name', r.author_name, 'comment', r.comment,
                           'overall', r.overall, 'verified', r.verified, 'created_at', r.created_at,
                           'criteria', (select coalesce(jsonb_object_agg(c.criterion, c.score), '{}'::jsonb)
                                          from public.review_criteria c where c.review_id = r.id)) as obj
                    from public.reviews r
                   where r.artisan_id = v_a.id and r.status = 'published'
                   order by r.verified desc, r.created_at desc limit 50) rv)
  );
  return v_out;
end $$;

-- ---------------------------------------------------------------------------
-- Contact tracking (channel only; no visitor data, no message content)
-- ---------------------------------------------------------------------------
create or replace function public.track_contact(p_artisan uuid, p_channel text, p_device text default null)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if p_channel not in ('call','whatsapp','directions','profile_view','social') then
    raise exception 'invalid_channel';
  end if;
  if not exists (select 1 from public.artisans where id = p_artisan and status = 'approved') then return; end if;
  if p_device is not null and char_length(p_device) between 16 and 128 then
    perform public._rate_check(public._hash_subject(p_device), 'track', 200, interval '1 day');
  end if;
  insert into public.contact_events (artisan_id, channel) values (p_artisan, p_channel);
end $$;

-- ---------------------------------------------------------------------------
-- Interaction verification: visitor requests → code; artisan confirms completion; visitor reviews with code
-- ---------------------------------------------------------------------------
create or replace function public.create_service_request(p_artisan uuid, p_device text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text; v_owner uuid; v_code text; v_tries integer := 0;
begin
  if p_device is null or char_length(p_device) not between 16 and 128 then raise exception 'invalid_device'; end if;
  select user_id into v_owner from public.artisans where id = p_artisan and status = 'approved';
  if not found then raise exception 'artisan_not_found'; end if;
  if v_owner is not null and v_owner = auth.uid() then raise exception 'owner_cannot_request'; end if;
  v_hash := public._hash_subject(p_device);
  perform public._rate_check(v_hash, 'service_request', 3, interval '1 day');
  if exists (select 1 from public.service_requests where artisan_id = p_artisan and device_hash = v_hash and status = 'open') then
    raise exception 'request_already_open';
  end if;
  loop
    v_code := lpad((floor(random() * 1000000))::int::text, 6, '0');
    begin
      insert into public.service_requests (artisan_id, code, device_hash, created_by)
      values (p_artisan, v_code, v_hash, auth.uid());
      return v_code;
    exception when unique_violation then
      v_tries := v_tries + 1;
      if v_tries > 10 then raise exception 'try_again'; end if;
    end;
  end loop;
end $$;

-- Artisan (owner) confirms the job was done by entering the code the customer shows them
create or replace function public.confirm_service_request(p_code text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_code !~ '^[0-9]{6}$' then raise exception 'invalid_code'; end if;
  perform public._rate_check(public._hash_subject(auth.uid()::text), 'confirm', 15, interval '1 hour');
  update public.service_requests sr set status = 'completed', completed_at = now()
   where sr.code = p_code and sr.status = 'open'
     and sr.artisan_id in (select id from public.artisans where user_id = auth.uid())
   returning sr.id into v_id;
  if v_id is null then raise exception 'invalid_code'; end if;
  return v_id;
end $$;

create or replace function public.my_service_requests()
returns table (id uuid, status text, created_at timestamptz, completed_at timestamptz, reviewed boolean)
language sql stable security definer set search_path = public as $$
  select sr.id, sr.status, sr.created_at, sr.completed_at,
         exists (select 1 from public.reviews r where r.service_request_id = sr.id)
    from public.service_requests sr
   where sr.artisan_id in (select a.id from public.artisans a where a.user_id = auth.uid())
   order by sr.created_at desc limit 50;
$$;

-- ---------------------------------------------------------------------------
-- Reviews
-- ---------------------------------------------------------------------------
create or replace function public.submit_review(
  p_artisan uuid, p_ratings jsonb, p_comment text, p_author text, p_code text, p_device text
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_owner uuid; v_hash text; v_sr public.service_requests%rowtype; v_verified boolean := false;
  v_weights jsonb; v_overall numeric := 0; v_rid uuid; v_status text; v_crit text; v_score integer;
  v_policy jsonb; v_need_approval boolean;
begin
  if p_device is null or char_length(p_device) not between 16 and 128 then raise exception 'invalid_device'; end if;
  select user_id into v_owner from public.artisans where id = p_artisan and status = 'approved';
  if not found then raise exception 'artisan_not_found'; end if;
  if v_owner is not null and v_owner = auth.uid() then raise exception 'owner_cannot_review'; end if;
  if p_comment is not null and char_length(p_comment) > 1000 then raise exception 'comment_too_long'; end if;
  if p_author is not null and char_length(p_author) > 40 then raise exception 'author_too_long'; end if;

  select value into v_weights from public.settings where key = 'review_weights';
  v_weights := coalesce(v_weights, '{"quality":0.40,"punctuality":0.25,"behavior":0.20,"value":0.15}'::jsonb);
  select value into v_policy from public.settings where key = 'review_policy';
  v_need_approval := coalesce((v_policy->>'unverified_requires_approval')::boolean, true);

  -- validate all four criteria
  for v_crit in select jsonb_object_keys(v_weights) loop
    begin
      v_score := (p_ratings->>v_crit)::integer;
    exception when others then raise exception 'invalid_rating';
    end;
    if v_score is null or v_score not between 1 and 5 then raise exception 'invalid_rating'; end if;
    v_overall := v_overall + v_score * (v_weights->>v_crit)::numeric;
  end loop;
  v_overall := round(v_overall, 2);

  v_hash := public._hash_subject(p_device);
  perform public._rate_check(v_hash, 'review', 5, interval '1 day');

  if p_code is not null and p_code <> '' then
    perform public._rate_check(v_hash, 'review_code_attempt', 8, interval '1 hour');
    select * into v_sr from public.service_requests
     where artisan_id = p_artisan and code = p_code and status = 'completed'
       and not exists (select 1 from public.reviews r where r.service_request_id = service_requests.id)
     for update;
    if not found then raise exception 'invalid_code'; end if;
    v_verified := true;
  else
    if exists (select 1 from public.review_private rp join public.reviews r on r.id = rp.review_id
                where rp.device_hash = v_hash and r.artisan_id = p_artisan
                  and rp.created_at > now() - interval '30 days') then
      raise exception 'already_reviewed';
    end if;
  end if;

  v_status := case when v_verified or not v_need_approval then 'published' else 'pending' end;

  insert into public.reviews (artisan_id, service_request_id, author_name, comment, overall, verified, status)
  values (p_artisan, case when v_verified then v_sr.id end, nullif(trim(p_author), ''),
          nullif(trim(p_comment), ''), v_overall, v_verified, v_status)
  returning id into v_rid;

  insert into public.review_private (review_id, device_hash) values (v_rid, v_hash);
  insert into public.review_criteria (review_id, criterion, score)
  select v_rid, k, (p_ratings->>k)::integer from jsonb_object_keys(v_weights) k;

  perform public.refresh_artisan_rating(p_artisan);
  return jsonb_build_object('id', v_rid, 'verified', v_verified, 'status', v_status, 'overall', v_overall);
end $$;

-- ---------------------------------------------------------------------------
-- Reports
-- ---------------------------------------------------------------------------
create or replace function public.submit_report(
  p_type text, p_target uuid, p_reason text, p_details text, p_device text
) returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_hash text;
begin
  if p_device is null or char_length(p_device) not between 16 and 128 then raise exception 'invalid_device'; end if;
  if p_type not in ('review','artisan','photo','link') then raise exception 'invalid_type'; end if;
  if p_reason not in ('spam','fake','offensive','wrong_info','other') then raise exception 'invalid_reason'; end if;
  if p_details is not null and char_length(p_details) > 500 then raise exception 'details_too_long'; end if;
  v_hash := public._hash_subject(p_device);
  perform public._rate_check(v_hash, 'report', 10, interval '1 day');
  insert into public.reports (target_type, target_id, reason, details, reporter_hash)
  values (p_type, p_target, p_reason, nullif(trim(p_details), ''), v_hash)
  on conflict (target_type, target_id, reporter_hash) do nothing;
end $$;

-- ---------------------------------------------------------------------------
-- Artisan creation (self-registration and admin entry share one validated path)
-- ---------------------------------------------------------------------------
create or replace function public._create_artisan(p_payload jsonb, p_owner uuid, p_admin boolean, p_phone_verified boolean default false)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare
  v_id uuid; v_phone text; v_wa text; v_name text; v_type text; v_city uuid; v_nb uuid;
  v_lat double precision; v_lng double precision; v_cat uuid; v_extra uuid[]; v_specs uuid[]; v_cov uuid[];
  v_radius integer; v_link jsonb; v_cnt integer;
begin
  v_name := trim(coalesce(p_payload->>'full_name', ''));
  if char_length(v_name) not between 2 and 80 then raise exception 'invalid_name'; end if;
  v_phone := public.normalize_phone(p_payload->>'phone');
  if v_phone is null then raise exception 'invalid_phone'; end if;
  v_wa := public.normalize_phone(nullif(p_payload->>'whatsapp', ''));
  if nullif(p_payload->>'whatsapp', '') is not null and v_wa is null then raise exception 'invalid_whatsapp'; end if;
  v_type := coalesce(p_payload->>'service_type', 'fixed');
  if v_type not in ('fixed','mobile','both') then raise exception 'invalid_service_type'; end if;
  if char_length(coalesce(p_payload->>'bio', '')) > 1000 then raise exception 'bio_too_long'; end if;

  begin
    v_lat := (p_payload->>'lat')::double precision;
    v_lng := (p_payload->>'lng')::double precision;
  exception when others then raise exception 'invalid_location'; end;
  if v_lat is null or v_lng is null or v_lat not between 27 and 36 or v_lng not between -13.5 and -0.9 then
    raise exception 'invalid_location';
  end if;

  select id into v_city from public.cities where is_active order by created_at limit 1;
  if v_city is null then raise exception 'no_active_city'; end if;
  v_nb := nullif(p_payload->>'neighborhood_id', '')::uuid;
  if v_nb is not null and not exists (select 1 from public.neighborhoods where id = v_nb and is_active) then
    raise exception 'invalid_neighborhood';
  end if;

  v_cat := (p_payload->>'category_id')::uuid;
  if v_cat is null or not exists (select 1 from public.categories where id = v_cat and is_active) then
    raise exception 'invalid_category';
  end if;
  select coalesce(array_agg(x::uuid), '{}') into v_extra from jsonb_array_elements_text(coalesce(p_payload->'extra_category_ids', '[]'::jsonb)) x;
  select coalesce(array_agg(x::uuid), '{}') into v_specs from jsonb_array_elements_text(coalesce(p_payload->'specialty_ids', '[]'::jsonb)) x;
  select coalesce(array_agg(x::uuid), '{}') into v_cov from jsonb_array_elements_text(coalesce(p_payload->'service_neighborhood_ids', '[]'::jsonb)) x;
  v_radius := nullif(p_payload->>'service_radius_m', '')::integer;
  if v_type in ('mobile','both') and coalesce(array_length(v_cov, 1), 0) = 0 and v_radius is null then
    raise exception 'coverage_required';
  end if;
  if v_radius is not null and v_radius not between 500 and 50000 then raise exception 'invalid_radius'; end if;

  if p_owner is not null and not p_admin and exists (
       select 1 from public.artisans where user_id = p_owner and status <> 'archived') then
    raise exception 'profile_exists';
  end if;

  begin
    insert into public.artisans (user_id, full_name, phone, phone_verified, whatsapp, bio, bio_alt, bio_alt_lang,
                                 service_type, city_id, neighborhood_id, status, approved_at)
    values (p_owner, v_name, v_phone, p_phone_verified, v_wa, nullif(trim(p_payload->>'bio'), ''),
            nullif(trim(p_payload->>'bio_alt'), ''), nullif(p_payload->>'bio_alt_lang', ''),
            v_type, v_city, v_nb, case when p_admin then 'approved' else 'pending' end,
            case when p_admin then now() end)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'duplicate_phone';
  end;

  insert into public.artisan_locations (artisan_id, geog, address_hint, is_public_exact)
  values (v_id, ST_SetSRID(ST_MakePoint(v_lng, v_lat), 4326)::geography,
          nullif(left(trim(coalesce(p_payload->>'address_hint', '')), 200), ''),
          coalesce((p_payload->>'is_public_exact')::boolean, true));

  insert into public.artisan_categories (artisan_id, category_id, is_primary) values (v_id, v_cat, true);
  insert into public.artisan_categories (artisan_id, category_id, is_primary)
  select v_id, c.id, false from public.categories c where c.id = any (v_extra) and c.id <> v_cat and c.is_active;

  insert into public.artisan_specialties (artisan_id, specialty_id)
  select v_id, s.id from public.specialties s
   where s.id = any (v_specs) and s.is_active
     and s.category_id in (select category_id from public.artisan_categories where artisan_id = v_id);

  if v_type in ('mobile','both') then
    insert into public.service_areas (artisan_id, neighborhood_id)
    select v_id, n.id from public.neighborhoods n where n.id = any (v_cov) and n.is_active;
    if v_radius is not null then
      insert into public.service_areas (artisan_id, radius_m) values (v_id, v_radius);
    end if;
  end if;

  v_cnt := 0;
  for v_link in select * from jsonb_array_elements(coalesce(p_payload->'links', '[]'::jsonb)) loop
    v_cnt := v_cnt + 1;
    if v_cnt > 8 then exit; end if;
    if not public._valid_social_url(v_link->>'platform', v_link->>'url') then raise exception 'invalid_link'; end if;
    insert into public.social_links (artisan_id, platform, url)
    values (v_id, v_link->>'platform', v_link->>'url') on conflict do nothing;
  end loop;

  return v_id;
end $$;

create or replace function public.register_artisan(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := auth.uid(); v_auth_phone text; v_payload jsonb := p_payload; v_verified boolean := false;
  v_id uuid; v_slug text; v_require boolean;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  perform public._rate_check(public._hash_subject(v_uid::text), 'register', 5, interval '1 day');
  select phone into v_auth_phone from auth.users where id = v_uid;
  if nullif(v_auth_phone, '') is not null then
    -- the phone proven through OTP always wins over what was typed
    v_payload := jsonb_set(v_payload, '{phone}', to_jsonb(v_auth_phone));
    v_verified := true;
  end if;
  select coalesce((value)::boolean, false) into v_require from public.settings where key = 'require_phone_verification';
  if coalesce(v_require, false) and not v_verified then raise exception 'phone_verification_required'; end if;
  v_id := public._create_artisan(v_payload, v_uid, false, v_verified);
  select slug into v_slug from public.artisans where id = v_id;
  return jsonb_build_object('id', v_id, 'slug', v_slug);
end $$;

create or replace function public.admin_create_artisan(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid; v_slug text;
begin
  if not public.is_super_admin() then raise exception 'forbidden'; end if;
  v_id := public._create_artisan(p_payload, null, true, false);
  select slug into v_slug from public.artisans where id = v_id;
  return jsonb_build_object('id', v_id, 'slug', v_slug);
end $$;

-- ---------------------------------------------------------------------------
-- Admin helpers
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_artisan_status(p_id uuid, p_status text, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'forbidden'; end if;
  if p_status not in ('pending','approved','rejected','suspended','archived') then raise exception 'invalid_status'; end if;
  update public.artisans set
    status = p_status,
    status_reason = nullif(trim(p_reason), ''),
    approved_at = case when p_status = 'approved' then coalesce(approved_at, now()) else approved_at end,
    needs_review = case when p_status = 'approved' then false else needs_review end,
    deleted_at = case when p_status = 'archived' then now() else null end
  where id = p_id;
end $$;

create or replace function public.admin_possible_duplicates(p_id uuid)
returns table (id uuid, full_name text, phone text, status text, similarity real, same_phone boolean)
language sql stable security definer set search_path = public, extensions as $$
  select o.id, o.full_name, o.phone, o.status,
         similarity(lower(o.full_name), lower(a.full_name)) as similarity,
         (o.phone = a.phone) as same_phone
    from public.artisans a
    join public.artisans o on o.id <> a.id and o.status <> 'archived'
   where a.id = p_id and public.is_admin()
     and (o.phone = a.phone or similarity(lower(o.full_name), lower(a.full_name)) > 0.55)
   order by 5 desc limit 10;
$$;

create or replace function public.admin_stats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'artisans', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from public.artisans group by status) s),
    'reviews', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from public.reviews group by status) s),
    'reports_open', (select count(*) from public.reports where status = 'open'),
    'photos_pending', (select count(*) from public.artisan_photos where status = 'pending'),
    'links_unverified', (select count(*) from public.social_links where status = 'unverified'),
    'contacts_30d', (select coalesce(jsonb_object_agg(channel, n), '{}'::jsonb) from (
        select channel, count(*) n from public.contact_events where created_at > now() - interval '30 days' group by channel) s),
    'top_categories', (select coalesce(jsonb_agg(jsonb_build_object('name_ar', c.name_ar, 'name_fr', c.name_fr, 'n', q.n) order by q.n desc), '[]'::jsonb) from (
        select ac.category_id, count(*) n from public.artisan_categories ac
          join public.artisans a on a.id = ac.artisan_id and a.status = 'approved'
         where ac.is_primary group by ac.category_id order by n desc limit 5) q
        join public.categories c on c.id = q.category_id)
  );
end $$;

create or replace function public.my_artisan_stats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from public.artisans where user_id = auth.uid() and status <> 'archived' limit 1;
  if v_id is null then return null; end if;
  return jsonb_build_object(
    'artisan_id', v_id,
    'events_30d', (select coalesce(jsonb_object_agg(channel, n), '{}'::jsonb) from (
        select channel, count(*) n from public.contact_events
         where artisan_id = v_id and created_at > now() - interval '30 days' group by channel) s),
    'completeness', (select (
        (case when a.avatar_path is not null then 1 else 0 end)
        + (case when char_length(coalesce(a.bio, '')) >= 40 then 1 else 0 end)
        + (case when (select count(*) from public.artisan_photos p where p.artisan_id = a.id and p.status <> 'rejected') >= 3 then 1 else 0 end)
        + (case when exists (select 1 from public.social_links sl where sl.artisan_id = a.id) then 1 else 0 end)
        + (case when exists (select 1 from public.artisan_specialties sp where sp.artisan_id = a.id) then 1 else 0 end)
      ) * 20 from public.artisans a where a.id = v_id)
  );
end $$;

grant execute on function
  public.search_artisans(double precision, double precision, integer, uuid, uuid, uuid, numeric, text, text, integer, integer),
  public.get_artisan_profile(text),
  public.track_contact(uuid, text, text),
  public.create_service_request(uuid, text),
  public.submit_review(uuid, jsonb, text, text, text, text),
  public.submit_report(text, uuid, text, text, text)
to anon, authenticated;

grant execute on function
  public.confirm_service_request(text),
  public.my_service_requests(),
  public.register_artisan(jsonb),
  public.admin_create_artisan(jsonb),
  public.admin_set_artisan_status(uuid, text, text),
  public.admin_possible_duplicates(uuid),
  public.admin_stats(),
  public.my_artisan_stats()
to authenticated;

-- Internal helpers must not be callable from the API
revoke execute on function public._create_artisan(jsonb, uuid, boolean, boolean) from public, anon, authenticated;
revoke execute on function public._hash_subject(text) from public, anon, authenticated;
revoke execute on function public._rate_check(text, text, integer, interval) from public, anon, authenticated;
revoke execute on function public.refresh_artisan_rating(uuid) from public, anon, authenticated;
