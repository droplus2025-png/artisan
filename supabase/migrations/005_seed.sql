-- ============================================================================
-- 005_seed.sql — Reference data only (city, neighborhoods, categories, specialties, settings).
-- NO fake artisans, reviews or photos. Neighborhood coordinates are approximate centroids:
-- admins can correct them in the dashboard (Neighborhoods table) — verify before launch.
-- ============================================================================
set search_path = public, extensions;

insert into public.cities (slug, name_ar, name_fr, center, default_radius_m)
values ('meknes', 'مكناس', 'Meknès', ST_SetSRID(ST_MakePoint(-5.5547, 33.8935), 4326)::geography, 10000)
on conflict (slug) do nothing;

insert into public.neighborhoods (city_id, slug, name_ar, name_fr, geog, radius_m)
select c.id, v.slug, v.name_ar, v.name_fr, ST_SetSRID(ST_MakePoint(v.lng, v.lat), 4326)::geography, v.r
from public.cities c, (values
  ('hamria',        'الحمرية',        'Hamria',          -5.5330, 33.8780, 1800),
  ('marjane',       'مرجان',          'Marjane',         -5.5120, 33.8650, 1800),
  ('sidi-baba',     'سيدي بابا',       'Sidi Baba',       -5.5460, 33.8650, 1500),
  ('toulal',        'تولال',          'Toulal',          -5.5900, 33.8550, 2000),
  ('ville-nouvelle','المدينة الجديدة', 'Ville Nouvelle',  -5.5380, 33.8870, 1800),
  ('medina',        'المدينة القديمة', 'Médina',          -5.5560, 33.8950, 1500),
  ('zitoune',       'الزيتون',        'Zitoune',         -5.5470, 33.8960, 1200),
  ('hay-ryad',      'حي الرياض',      'Hay Riad',        -5.5200, 33.8820, 1500),
  ('bassatine',     'البساتين',       'Bassatine',       -5.5580, 33.9040, 1500),
  ('rouamzine',     'الرواميزين',     'Rouamzine',       -5.5220, 33.9000, 1800),
  ('sbata',         'سباتة',          'Sbata',           -5.5800, 33.8800, 1800),
  ('wislane',       'وسلان',          'Wislane',         -5.4800, 33.8900, 2500)
) as v(slug, name_ar, name_fr, lng, lat, r)
where c.slug = 'meknes'
on conflict (city_id, slug) do nothing;

insert into public.categories (slug, name_ar, name_fr, icon, sort_order) values
  ('plumbers',      'سباكون',               'Plombiers',                         'droplet',  10),
  ('electricians',  'كهربائيون',            'Électriciens',                      'zap',      20),
  ('painters',      'صباغون',               'Peintres',                          'paint',    30),
  ('carpenters',    'نجارون',               'Menuisiers',                        'saw',      40),
  ('builders',      'بنّاؤون وعمال البناء', 'Maçons et ouvriers du bâtiment',    'brick',    50),
  ('hvac',          'تقنيو التكييف والتبريد','Techniciens climatisation et froid','snow',     60),
  ('metalworkers',  'حدادون ولحّامون',      'Ferronniers et soudeurs',           'flame',    70),
  ('mechanics',     'ميكانيكيون',           'Mécaniciens',                       'wrench',   80),
  ('appliances',    'تقنيو إصلاح الأجهزة',  'Réparateurs d''électroménager',     'plug',     90),
  ('locksmiths',    'صانعو الأقفال',        'Serruriers',                        'key',     100),
  ('tilers',        'مبلّطون (زلّايجية)',   'Carreleurs',                        'grid',    110),
  ('glaziers',      'زجّاجون',              'Vitriers',                          'square',  120),
  ('gardeners',     'بستانيون',             'Jardiniers',                        'leaf',    130),
  ('cleaners',      'محترفو التنظيف',       'Agents de nettoyage',               'sparkle', 140),
  ('other',         'حرف أخرى',             'Autres métiers',                    'more',    999)
on conflict (slug) do nothing;

insert into public.specialties (category_id, slug, name_ar, name_fr, sort_order)
select c.id, v.slug, v.name_ar, v.name_fr, v.so
from public.categories c
join (values
  ('plumbers','leak-repair','إصلاح التسربات','Réparation de fuites',1),
  ('plumbers','install','تركيب الحمامات والمطابخ','Installation sanitaire',2),
  ('plumbers','water-heater','سخانات الماء','Chauffe-eau',3),
  ('plumbers','drain','فتح المجاري','Débouchage',4),
  ('electricians','wiring','التمديدات الكهربائية','Installation électrique',1),
  ('electricians','repair','إصلاح الأعطال','Dépannage électrique',2),
  ('electricians','lighting','الإنارة','Éclairage',3),
  ('electricians','cctv','كاميرات المراقبة','Vidéosurveillance',4),
  ('painters','interior','صباغة الداخل','Peinture intérieure',1),
  ('painters','exterior','صباغة الواجهات','Peinture extérieure',2),
  ('painters','decor','ديكور وجبس','Décoration et plâtre',3),
  ('carpenters','doors-windows','أبواب ونوافذ','Portes et fenêtres',1),
  ('carpenters','kitchens','مطابخ وخزائن','Cuisines et placards',2),
  ('carpenters','furniture','أثاث','Mobilier',3),
  ('carpenters','aluminium','ألمنيوم','Aluminium',4),
  ('builders','masonry','بناء','Maçonnerie',1),
  ('builders','renovation','ترميم وإصلاح','Rénovation',2),
  ('builders','plaster','تجصيص','Plâtrerie',3),
  ('hvac','ac-install','تركيب المكيفات','Installation de climatiseurs',1),
  ('hvac','ac-repair','إصلاح المكيفات','Réparation de climatiseurs',2),
  ('hvac','fridge','تبريد وثلاجات','Froid et réfrigération',3),
  ('metalworkers','doors-gates','أبواب وبوابات حديدية','Portes et portails',1),
  ('metalworkers','welding','لحام','Soudure',2),
  ('metalworkers','railings','دربزين وسياجات','Rampes et garde-corps',3),
  ('mechanics','general','ميكانيك عامة','Mécanique générale',1),
  ('mechanics','electric','كهرباء السيارات','Électricité auto',2),
  ('mechanics','body','سمكرة وصباغة السيارات','Carrosserie',3),
  ('mechanics','motorbike','دراجات نارية','Motos',4),
  ('appliances','washing','غسالات','Machines à laver',1),
  ('appliances','tv','تلفزيونات','Téléviseurs',2),
  ('appliances','oven','أفران وطباخات','Fours et cuisinières',3),
  ('locksmiths','opening','فتح الأبواب','Ouverture de portes',1),
  ('locksmiths','keys','نسخ المفاتيح','Reproduction de clés',2),
  ('locksmiths','car-keys','مفاتيح السيارات','Clés de voiture',3),
  ('tilers','floor','تبليط الأرضيات','Carrelage sol',1),
  ('tilers','zellige','زليج تقليدي','Zellige traditionnel',2),
  ('tilers','marble','رخام','Marbre',3),
  ('glaziers','windows','زجاج النوافذ','Vitres de fenêtres',1),
  ('glaziers','mirrors','مرايا','Miroirs',2),
  ('glaziers','car-glass','زجاج السيارات','Vitres auto',3),
  ('gardeners','maintenance','صيانة الحدائق','Entretien de jardins',1),
  ('gardeners','landscaping','تصميم الحدائق','Aménagement paysager',2),
  ('gardeners','pruning','تقليم الأشجار','Taille d''arbres',3),
  ('cleaners','home','تنظيف المنازل','Nettoyage de maisons',1),
  ('cleaners','post-works','تنظيف بعد الأشغال','Nettoyage après travaux',2),
  ('cleaners','carpets','تنظيف الزرابي والأرائك','Nettoyage tapis et canapés',3)
) as v(cat, slug, name_ar, name_fr, so) on v.cat = c.slug
on conflict (category_id, slug) do nothing;

-- Ranking weights (editable by super admins). Weights need not sum to 1; they are relative.
insert into public.settings (key, value) values
  ('ranking', '{"distance":0.35,"rating":0.25,"volume":0.10,"completeness":0.10,"verified":0.10,"featured":0.10,"prior_mean":3.5,"prior_weight":5}'),
  ('review_weights', '{"quality":0.40,"punctuality":0.25,"behavior":0.20,"value":0.15}'),
  ('review_policy', '{"unverified_requires_approval":true}'),
  ('require_phone_verification', 'false'),
  ('search_defaults', '{"radius_m":10000,"max_radius_m":50000}')
on conflict (key) do nothing;

-- Random salt for hashing device tokens (generated once; never exposed through the API)
insert into public.app_secrets (key, value)
values ('device_salt', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (key) do nothing;
