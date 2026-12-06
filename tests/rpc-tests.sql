-- DB-level tests (run by tests/run-sql.sh). Any failed assertion aborts with an error.
\set ON_ERROR_STOP 1
create function pg_temp.ok(c boolean, msg text) returns void language plpgsql as $$ begin if c is not true then raise exception 'FAIL: %', msg; end if; end $$;
create function public.t_fails(q text, expect text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm like '%'||expect||'%' then return; end if;
    raise exception 'FAIL: expected error % but got %: %', expect, sqlerrm, q; end;
  raise exception 'FAIL: expected error % but statement succeeded: %', expect, q;
end $$;
grant execute on function public.t_fails(text,text) to anon, authenticated;

insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000a1','super@x'),('00000000-0000-0000-0000-0000000000a2','mod@x'),
 ('00000000-0000-0000-0000-0000000000b1','owner1@x'),('00000000-0000-0000-0000-0000000000b2','owner2@x'),
 ('00000000-0000-0000-0000-0000000000c1','visitor@x');
insert into admin_users (user_id, role) values ('00000000-0000-0000-0000-0000000000a1','super'),('00000000-0000-0000-0000-0000000000a2','moderator');

-- ===== admin creates artisans (as super admin)
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',false);
create temp table ids(k text, v uuid);
grant all on ids to public;
insert into ids select 'plumb', id from categories where slug='plumbers';
insert into ids select 'elec', id from categories where slug='electricians';
insert into ids select 'hamria', id from neighborhoods where slug='hamria';
insert into ids select 'medina', id from neighborhoods where slug='medina';
insert into ids select 'wislane', id from neighborhoods where slug='wislane';
insert into ids select 'leak', s.id from specialties s join categories c on c.id=s.category_id where c.slug='plumbers' and s.slug='leak-repair';
create function pg_temp.i(k text) returns uuid language sql as $$ select v from ids where ids.k=$1 $$;

select (admin_create_artisan(jsonb_build_object('full_name','Near Plumber','phone','0612345678','service_type','fixed',
  'lat',33.8780,'lng',-5.5330,'neighborhood_id',pg_temp.i('hamria'),'category_id',pg_temp.i('plumb'),
  'specialty_ids',jsonb_build_array(pg_temp.i('leak')),'bio','Plumber with ten years experience in Meknes homes.',
  'links',jsonb_build_array(jsonb_build_object('platform','facebook','url','https://facebook.com/near'))))->>'id')::uuid as id \gset near_
select (admin_create_artisan(jsonb_build_object('full_name','Far Plumber','phone','0612345679','service_type','fixed',
  'lat',33.8900,'lng',-5.4800,'neighborhood_id',pg_temp.i('wislane'),'category_id',pg_temp.i('plumb'))))->>'id' as id \gset far_
select (admin_create_artisan(jsonb_build_object('full_name','Mobile Electrician','phone','0612345680','service_type','mobile',
  'lat',33.8900,'lng',-5.4800,'neighborhood_id',pg_temp.i('wislane'),'category_id',pg_temp.i('elec'),
  'service_neighborhood_ids',jsonb_build_array(pg_temp.i('hamria')))))->>'id' as id \gset mob_
select pg_temp.ok((select count(*) from artisans where status='approved')=3,'admin-created artisans approved');
select t_fails($q$select admin_create_artisan('{"full_name":"Dup","phone":"0612345678","lat":33.88,"lng":-5.53,"category_id":"$q$||pg_temp.i('plumb')||$q$"}')$q$,'duplicate_phone');
select t_fails($q$select admin_create_artisan('{"full_name":"Mob Two","phone":"0612345000","service_type":"mobile","lat":33.88,"lng":-5.53,"category_id":"$q$||pg_temp.i('plumb')||$q$"}')$q$,'coverage_required');
reset role;

-- ===== anonymous search
set role anon; select set_config('request.jwt.claim.sub','',false);
create temp table r1 as select * from search_artisans(33.8780,-5.5330,5000,null,null,null,0,null,'relevance',20,0);
select pg_temp.ok((select count(*) from r1)=2,'radius 5km returns near fixed + mobile covering Hamria (far fixed excluded)');
select pg_temp.ok((select full_name from r1 order by distance_m limit 1)='Near Plumber','nearest first');
select pg_temp.ok((select count(*) from search_artisans(33.8780,-5.5330,5000,pg_temp.i('elec')))=1,'category filter');
select pg_temp.ok((select count(*) from search_artisans(33.8780,-5.5330,5000,null,pg_temp.i('leak')))=1,'specialty filter');
select pg_temp.ok((select count(*) from search_artisans(33.8780,-5.5330,30000))=3,'30km radius returns all');
select pg_temp.ok((select count(*) from search_artisans(null,null,null))=3 and (select bool_and(not has_origin) from search_artisans(null,null,null)),'search without GPS works');
select pg_temp.ok((select count(*) from search_artisans(33.88,-5.53,30000,null,null,null,0,'mobile'))=1,'service-type filter mobile');
select pg_temp.ok((select rating_avg from r1 limit 1) is null,'new artisan has no rating shown');
select pg_temp.ok((select count(*) from artisans)=3,'anon sees approved only');
select t_fails('select * from app_secrets','permission denied');
select t_fails('select * from review_private','permission denied');
select t_fails('select * from reports','permission denied');
reset role;

-- ===== artisan registration (owner1)
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false);
select (register_artisan(jsonb_build_object('full_name','Owner One','phone','+212 6 11 11 11 11','service_type','fixed',
  'lat',33.89,'lng',-5.55,'neighborhood_id',pg_temp.i('medina'),'category_id',pg_temp.i('plumb'))))->>'id' as id \gset own_
select pg_temp.ok((select status from artisans where id=:'own_id')='pending','self-registered artisan is pending');
select t_fails($q$select register_artisan('{"full_name":"Again","phone":"0622222222","lat":33.89,"lng":-5.55,"category_id":"$q$||pg_temp.i('plumb')||$q$"}')$q$,'profile_exists');
select t_fails($q$select register_artisan('{"full_name":"X","phone":"0622222222","lat":33.89,"lng":-5.55,"category_id":"$q$||pg_temp.i('plumb')||$q$"}')$q$,'invalid_name');
-- privilege escalation attempts
update artisans set status='approved', is_verified=true, is_featured=true, rating_sum=500, rating_count=100 where id=:'own_id';
select pg_temp.ok((select status='pending' and not is_verified and not is_featured and rating_count=0 from artisans where id=:'own_id'),'owner cannot self-approve / fake rating');
update artisans set bio='Hello, I fix pipes and heaters across all of Meknes.' where id=:'own_id';
insert into artisan_photos (artisan_id, storage_path, thumb_path, status) values (:'own_id', :'own_id'||'/a.webp', :'own_id'||'/t_a.webp','approved');
select pg_temp.ok((select status from artisan_photos where artisan_id=:'own_id')='pending','photo insert forced pending');
update artisan_photos set status='approved' where artisan_id=:'own_id';
select pg_temp.ok((select status from artisan_photos where artisan_id=:'own_id')='pending','photo update cannot self-approve');
select t_fails($q$insert into artisan_photos (artisan_id, storage_path, thumb_path) values ('$q$||:'own_id'||$q$','00000000-0000-0000-0000-000000000000/x.webp','$q$||:'own_id'||$q$/t.webp')$q$,'check constraint');
select t_fails($q$insert into social_links (artisan_id, platform, url) values ('$q$||:'own_id'||$q$','facebook','https://evil.example/x')$q$,'violates');
select t_fails($q$insert into social_links (artisan_id, platform, url) values ('$q$||:'own_id'||$q$','website','http://plain.example')$q$,'violates');
insert into social_links (artisan_id, platform, url, status) values (:'own_id','instagram','https://instagram.com/own','verified');
select pg_temp.ok((select status from social_links where url='https://instagram.com/own')='unverified','link status forced unverified');
-- cannot touch other artisan
update artisans set full_name='Hacked' where id=:'near_id';
select pg_temp.ok((select full_name from artisans where id=:'near_id')='Near Plumber','cannot edit others');
select t_fails('select admin_stats()','forbidden');
select t_fails($q$select admin_set_artisan_status('$q$||:'own_id'||$q$','approved')$q$,'forbidden');
reset role;

-- ===== moderation by super admin, then verified review flow
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',false);
select admin_set_artisan_status(:'own_id','approved');
select pg_temp.ok((select (admin_stats()->'artisans'->>'approved')::int)=4,'stats count');
reset role;

set role anon; select set_config('request.jwt.claim.sub','',false);
select pg_temp.ok((select count(*) from artisans where id=:'own_id')=1,'approved artisan now visible');
select pg_temp.ok((select count(*) from artisan_photos)=0,'pending photo hidden from anon');
-- unverified review => pending, not counted
select submit_review(:'near_id','{"quality":5,"punctuality":4,"behavior":5,"value":4}','Good job','Karim',null,'device-token-aaaaaaaaaaaa');
select pg_temp.ok((select rating_count from artisans where id=:'near_id')=0,'unverified review pending until moderated');
select t_fails($q$select submit_review('$q$||:'near_id'||$q$','{"quality":5,"punctuality":4,"behavior":5,"value":4}','again','K',null,'device-token-aaaaaaaaaaaa')$q$,'already_reviewed');
select t_fails($q$select submit_review('$q$||:'near_id'||$q$','{"quality":9,"punctuality":4,"behavior":5,"value":4}','x','K',null,'device-token-bbbbbbbbbbbb')$q$,'invalid_rating');
select t_fails($q$select submit_review('$q$||:'near_id'||$q$','{"quality":5,"punctuality":4,"behavior":5,"value":4}','x','K','123456','device-token-bbbbbbbbbbbb')$q$,'invalid_code');
-- service request -> code -> artisan confirms -> verified review
select create_service_request(:'own_id','device-token-cccccccccccc') as code \gset
select t_fails($q$select create_service_request('$q$||:'own_id'||$q$','device-token-cccccccccccc')$q$,'request_already_open');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b2',false);
select t_fails($q$select confirm_service_request('$q$||:'code'||$q$')$q$,'invalid_code');   -- someone else's code
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false);
select t_fails($q$select submit_review('$q$||:'own_id'||$q$','{"quality":5,"punctuality":5,"behavior":5,"value":5}','self','Me',null,'device-token-dddddddddddd')$q$,'owner_cannot_review');
select confirm_service_request(:'code');
select pg_temp.ok((select count(*) from my_service_requests() where status='completed')=1,'artisan sees completed request');
reset role;
set role anon; select set_config('request.jwt.claim.sub','',false);
select submit_review(:'own_id','{"quality":5,"punctuality":4,"behavior":5,"value":3}','Great','Sara',:'code','device-token-eeeeeeeeeeee') as res \gset
select pg_temp.ok((:'res'::jsonb->>'verified')='true' and (:'res'::jsonb->>'status')='published','code => verified+published');
select pg_temp.ok((select overall from reviews where id=(:'res'::jsonb->>'id')::uuid)=4.45,'weighted overall = 5*.4+4*.25+5*.2+3*.15');
select t_fails($q$select submit_review('$q$||:'own_id'||$q$','{"quality":5,"punctuality":4,"behavior":5,"value":3}','dup','Sara','$q$||:'code'||$q$','device-token-ffffffffffff')$q$,'invalid_code');
select pg_temp.ok((select rating_count=1 and verified_review_count=1 from artisans where id=:'own_id'),'aggregates updated');
-- ranking: new artisan w/o reviews not outranked by fake reputation; reviewed one has visible rating
select pg_temp.ok((select rating_avg from search_artisans(33.89,-5.55,5000) where id=:'own_id')=4.45,'rating shown with count');
-- reports + rate limit
select submit_report('review',(:'res'::jsonb->>'id')::uuid,'spam',null,'device-token-gggggggggggg');
reset role;

-- ===== moderator vs super
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a2',false);
select pg_temp.ok((select count(*) from reports)=1,'moderator reads reports');
update reviews set status='hidden' where id=(:'res'::jsonb->>'id')::uuid;
select pg_temp.ok((select rating_count from artisans where id=:'own_id')=0,'hiding a review updates aggregates');
select t_fails($q$select admin_set_artisan_status('$q$||:'near_id'||$q$','suspended')$q$,'forbidden');
select t_fails($q$insert into categories (slug,name_ar,name_fr) values ('x','x','x')$q$,'row-level security');
reset role;

-- ===== neighborhood helpers (migration 007)
set role anon; select set_config('request.jwt.claim.sub','',false);
select pg_temp.ok((select count(*) from neighborhood_points() where lat between 33 and 34 and lng between -6 and -5)>=8,'neighborhood_points readable by anon with sane coordinates');
select t_fails($q$select admin_upsert_neighborhood(null,'x-test','س','X',33.9,-5.5)$q$,'permission denied');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a2',false);
select t_fails($q$select admin_upsert_neighborhood(null,'x-test','س','X',33.9,-5.5)$q$,'forbidden');   -- moderator is not super
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',false);
select admin_upsert_neighborhood(null,'x-test','حي تجريبي','Test',33.9,-5.5) as nid \gset
select pg_temp.ok((select lat from neighborhood_points() where id=:'nid')=33.9,'super admin can add neighborhood with coordinates');
select t_fails($q$select admin_upsert_neighborhood(null,'bad slug','س','X',33.9,-5.5)$q$,'invalid_input');
select t_fails($q$select admin_upsert_neighborhood(null,'x-two','س','X',133.9,-5.5)$q$,'invalid_location');
reset role;
select 'ALL SQL TESTS PASSED' as result;
