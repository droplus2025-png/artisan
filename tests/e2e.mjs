// Browser smoke tests (Playwright/Chromium) against the REAL frontend code.
// Only the Supabase SDK is replaced by an in-page stub fed with TEST fixtures (no network, no real backend).
// What this proves: rendering, i18n/RTL, routing, geolocation flows, XSS-safety, mobile layout.
// What it cannot prove: real RLS/RPC behaviour — that is covered by tests/run-sql.sh on real PostgreSQL.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');

const PORT = 8799, BASE = `http://localhost:${PORT}`, OUT = process.env.SHOTS || '/tmp/shots';
mkdirSync(OUT, { recursive: true });
const server = spawn('node', ['scripts/dev-server.mjs'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));

const STUB = `
const D = ${JSON.stringify(fixtures())};
const hav = (a,b,c,d)=>{const r=Math.PI/180,x=Math.sin((c-a)*r/2)**2+Math.cos(a*r)*Math.cos(c*r)*Math.sin((d-b)*r/2)**2;return 2*6371008.8*Math.asin(Math.sqrt(x));};
window.__calls = [];
function qb(table){ let rows = D.tables[table] || []; const q = { then:(res,rej)=>Promise.resolve({data:rows,error:null,count:rows.length}).then(res,rej) };
  for (const m of ['select','order','eq','neq','in','or','range','limit','not','ilike']) q[m] = () => q; q.maybeSingle = () => Promise.resolve({data:null,error:null}); q.single = () => Promise.resolve({data:null,error:null}); return q; }
export function createClient(){ return {
  from: (t)=>qb(t),
  rpc: (name,a)=>{ window.__calls.push([name,a]); let data=null;
    if(name==='neighborhood_points') data=D.points;
    else if(name==='search_artisans'){ const has=a.p_lat!=null; data=D.artisans.filter(x=>!a.p_category||x.category_id===a.p_category).map(x=>({...x,has_origin:has,distance_m:has?Math.round(hav(a.p_lat,a.p_lng,x.lat,x.lng)):null})); if(has) data.sort((p,q)=>p.distance_m-q.distance_m); data.forEach(x=>x.total_count=data.length); }
    else if(name==='get_artisan_profile') data=D.profiles[a.p_slug]||null;
    else if(name==='submit_review') return Promise.resolve({data:null,error:{message:'invalid_rating'}});
    return Promise.resolve({data,error:null}); },
  auth:{ getSession:()=>Promise.resolve({data:{session:null}}), onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}), signOut:()=>Promise.resolve({}) },
  storage:{ from:()=>({}) } }; }`;

function fixtures() {
  const cats = [['plumbers', 'سباكون', 'Plombiers', 'droplet'], ['electricians', 'كهربائيون', 'Électriciens', 'zap'], ['painters', 'صباغون', 'Peintres', 'paint'], ['carpenters', 'نجارون', 'Menuisiers', 'saw'], ['other', 'حرف أخرى', 'Autres métiers', 'more']]
    .map(([slug, a, f, icon], i) => ({ id: 'c' + i, slug, name_ar: a, name_fr: f, icon, sort_order: i, is_active: true }));
  const nbs = [['hamria', 'الحمرية', 'Hamria', 33.878, -5.533], ['medina', 'المدينة القديمة', 'Médina', 33.895, -5.556]]
    .map(([slug, a, f], i) => ({ id: 'n' + i, slug, name_ar: a, name_fr: f, radius_m: 1500, is_active: true, city_id: 'x' }));
  const base = (i, name, lat, lng, extra = {}) => ({ id: 'a' + i, slug: 's' + i, full_name: name, avatar_path: null, phone: '+21261234567' + i, whatsapp: '+21261234567' + i, service_type: 'fixed',
    neighborhood_id: 'n0', neighborhood_name_ar: 'الحمرية', neighborhood_name_fr: 'Hamria', category_id: 'c0', category_name_ar: 'سباكون', category_name_fr: 'Plombiers',
    specialties: [{ id: 's1', name_ar: 'إصلاح التسربات', name_fr: 'Réparation de fuites' }], rating_avg: null, rating_count: 0, verified_review_count: 0, is_verified: false,
    is_featured: false, is_sponsored: false, lat, lng, photos: [], score: 0.5, ...extra });
  const artisans = [base(1, 'Far Plumber', 33.89, -5.48), base(2, 'Near Plumber', 33.8781, -5.5331, { rating_avg: 4.5, rating_count: 3, is_verified: true, is_featured: true }),
    base(3, '<img src=x onerror="window.__xss=1">Evil', 33.885, -5.54, { category_id: 'c1', category_name_ar: 'كهربائيون', category_name_fr: 'Électriciens' })];
  const profile = { ...artisans[1], bio: 'Plombier <b>expérimenté</b>', bio_alt: null, status: 'approved', is_sponsored: false, phone_verified: false, exact_location: false, address_hint: null,
    neighborhood: { id: 'n0', name_ar: 'الحمرية', name_fr: 'Hamria' }, categories: [{ id: 'c0', slug: 'plumbers', name_ar: 'سباكون', name_fr: 'Plombiers', is_primary: true }],
    service_areas: [], links: [{ id: 'l1', platform: 'facebook', url: 'https://facebook.com/near', status: 'verified' }, { id: 'l2', platform: 'website', url: 'javascript:alert(1)', status: 'unverified' }],
    projects: [], photos: [], criteria_avg: { quality: 4.5, punctuality: 4, behavior: 5, value: 4 },
    reviews: [{ id: 'r1', author_name: '<script>window.__xss=2</script>', comment: 'Très bien', overall: 4.5, verified: true, created_at: '2026-11-01T10:00:00Z', criteria: {} }] };
  return { tables: { categories: cats, specialties: [{ id: 's1', category_id: 'c0', slug: 'leak-repair', name_ar: 'إصلاح التسربات', name_fr: 'Réparation de fuites', sort_order: 1, is_active: true }],
    neighborhoods: nbs, settings: [{ key: 'require_phone_verification', value: false }] },
    points: [{ id: 'n0', lat: 33.878, lng: -5.533 }, { id: 'n1', lat: 33.895, lng: -5.556 }], artisans, profiles: { s2: profile } };
}

const browser = await chromium.launch();
const results = [];
const ok = (name) => { results.push(name); console.log('  ✓', name); };

async function newPage(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ar-MA', ...opts });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED|net::/.test(m.text())) errors.push('console: ' + m.text()); });
  await page.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.__APP_CONFIG__={supabaseUrl:"https://x.supabase.co",supabaseAnonKey:"anon",siteUrl:""}' }));
  await page.route('**/supabase-js@*/**', (r) => r.fulfill({ contentType: 'text/javascript', body: STUB }));
  await page.route(/unpkg\.com|fonts\.(googleapis|gstatic)\.com|tile\.openstreetmap/, (r) => r.abort());
  return { ctx, page, errors };
}
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

try {
  // ---------- 1. Arabic default, RTL, home
  let { ctx, page, errors } = await newPage();
  await page.goto(BASE + '/'); await page.waitForSelector('.cat-tile');
  assert.equal(await page.getAttribute('html', 'dir'), 'rtl'); assert.equal(await page.getAttribute('html', 'lang'), 'ar');
  assert.match(await page.textContent('h1'), /أقرب حرفي/); assert.equal(await page.locator('.cat-tile').count(), 5);
  assert.ok(await noOverflow(page), 'no horizontal overflow (ar, 390px)');
  await page.screenshot({ path: `${OUT}/home-ar-mobile.png`, fullPage: true }); ok('home renders in Arabic with RTL, no overflow');

  // ---------- 2. language switch keeps page + query state
  await page.goto(BASE + '/search?cat=plumbers&sort=recent'); await page.waitForSelector('.artisan-card');
  await page.click('.lang button[lang="fr"]'); await page.waitForFunction(() => document.documentElement.lang === 'fr');
  assert.equal(await page.getAttribute('html', 'dir'), 'ltr');
  assert.equal(new URL(page.url()).search, '?cat=plumbers&sort=recent', 'query preserved on language switch');
  assert.match(await page.textContent('h1'), /Résultats/); assert.equal(await page.inputValue('.filters select >> nth=0'), 'plumbers');
  await page.screenshot({ path: `${OUT}/search-fr-mobile.png`, fullPage: true });
  assert.ok(await noOverflow(page), 'no overflow (fr)'); ok('language switch keeps URL/filters, flips to LTR French');
  await page.click('.lang button[lang="ar"]'); await page.waitForFunction(() => document.documentElement.dir === 'rtl'); ok('switch back to Arabic restores RTL');

  // ---------- 3. XSS: hostile names/reviews render as text only
  await page.goto(BASE + '/search'); await page.waitForSelector('.artisan-card');
  assert.equal(await page.evaluate(() => window.__xss), undefined); assert.ok((await page.textContent('#results')).includes('<img src=x'), 'hostile name shown literally');
  await page.goto(BASE + '/artisan/s2'); await page.waitForSelector('.profile-head');
  assert.equal(await page.evaluate(() => window.__xss), undefined); assert.ok((await page.textContent('.reviews')).includes('<script>'), 'hostile review text literal');
  ok('XSS payloads in name/bio/review are inert');

  // ---------- 4. Profile: contact links, safe external links, JSON-LD, review validation
  const tel = await page.getAttribute('.action-bar a[href^="tel:"]', 'href'); assert.match(tel, /^tel:\+212/);
  assert.match(await page.getAttribute('.action-bar a[href^="https://wa.me/"]', 'href'), /^https:\/\/wa\.me\/212/);
  const ext = page.locator('a.chip-link'); assert.equal(await ext.count(), 2);
  assert.equal(await ext.nth(0).getAttribute('rel'), 'noopener noreferrer nofollow ugc'); assert.equal(await ext.nth(0).getAttribute('target'), '_blank');
  assert.equal(await ext.nth(1).getAttribute('href'), '#', 'javascript: URL neutralised');
  assert.ok(JSON.parse(await page.textContent('script[type="application/ld+json"]'))['@type'] === 'LocalBusiness');
  await page.click('#reviews .btn-primary'); await page.waitForSelector('.sheet form'); await page.click('.sheet button[type=submit]');
  assert.ok((await page.textContent('.sheet p.error-text')).trim().length > 0, 'incomplete review rejected client-side');
  await page.screenshot({ path: `${OUT}/review-sheet-ar.png` }); await page.keyboard.press('Escape'); await page.waitForSelector('.sheet', { state: 'detached' });
  await page.screenshot({ path: `${OUT}/profile-ar-mobile.png`, fullPage: true }); assert.ok(await noOverflow(page), 'profile no overflow');
  ok('profile: tel/WhatsApp links, safe external links, JSON-LD, review validation, Esc closes dialog');
  assert.deepEqual(errors, [], 'no console errors'); await ctx.close();

  // ---------- 5. GPS DENIED → graceful fallback to manual neighborhood
  ({ ctx, page, errors } = await newPage({ permissions: [] }));
  await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = (_ok, err) => err({ code: 1, message: 'denied' }); });
  await page.goto(BASE + '/'); await page.waitForSelector('.loc-btn'); await page.click('.loc-btn');
  await page.waitForSelector('.loc-status.error-text'); assert.ok(await page.locator('.loc-control select').isVisible());
  await page.selectOption('.loc-control select', 'hamria'); await page.waitForFunction(() => /الحمرية/.test(document.querySelector('.loc-status').textContent));
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('ma:loc'))).source, 'manual');
  await page.screenshot({ path: `${OUT}/home-gps-denied-ar.png` });
  await page.goto(BASE + '/search'); await page.waitForSelector('.artisan-card');
  const calls = await page.evaluate(() => window.__calls.filter((c) => c[0] === 'search_artisans').pop()[1]);
  assert.equal(calls.p_lat, 33.878); ok('GPS denied → message + manual neighborhood works, search still runs');
  assert.deepEqual(errors, []); await ctx.close();

  // ---------- 6. GPS GRANTED → nearest first, rounded coordinates, nothing in URL
  ({ ctx, page, errors } = await newPage({ permissions: ['geolocation'], geolocation: { latitude: 33.87812, longitude: -5.53307 } }));
  await page.goto(BASE + '/'); await page.waitForSelector('.loc-btn'); await page.click('.loc-btn');
  await page.waitForFunction(() => /الحالي|موقعك/.test(document.querySelector('.loc-status').textContent));
  const loc = JSON.parse(await page.evaluate(() => localStorage.getItem('ma:loc'))); assert.deepEqual([loc.lat, loc.lng, loc.source], [33.878, -5.533, 'gps'], 'coordinates rounded to ~100 m');
  await page.goto(BASE + '/search'); await page.waitForSelector('.artisan-card');
  const names = await page.locator('.artisan-card h3').allTextContents(); assert.match(names[0], /Near Plumber/, 'nearest artisan first');
  assert.ok(await page.locator('.artisan-card .dist').first().isVisible()); assert.ok(!page.url().includes('33.8'), 'coordinates never in URL');
  await page.screenshot({ path: `${OUT}/search-gps-ar-mobile.png`, fullPage: true });
  await page.click('.seg button >> nth=1'); await page.waitForSelector('.map-wrap:not([hidden])'); await page.screenshot({ path: `${OUT}/search-map-fallback.png` }); ok('GPS granted → rounded coords, nearest first, distances shown, map view degrades gracefully offline');
  assert.deepEqual(errors, []); await ctx.close();

  // ---------- 7. protected routes
  ({ ctx, page, errors } = await newPage());
  await page.goto(BASE + '/admin'); await page.waitForURL(/\/login\?next=%2Fadmin|\/login\?next=\/admin/); ok('/admin redirects anonymous visitors to login');
  await page.goto(BASE + '/register'); await page.waitForSelector('.card a[href^="/login"]'); ok('/register asks anonymous visitors to sign in');
  await page.goto(BASE + '/login'); await page.waitForSelector('form'); await page.screenshot({ path: `${OUT}/login-ar.png` });
  await page.goto(BASE + '/nope'); await page.waitForSelector('.empty'); ok('unknown route shows 404 page');
  assert.deepEqual(errors, []); await ctx.close();

  // ---------- 8. desktop layout
  ({ ctx, page } = await newPage({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 }));
  await page.goto(BASE + '/'); await page.waitForSelector('.cat-tile'); await page.screenshot({ path: `${OUT}/home-ar-desktop.png` }); assert.ok(await noOverflow(page)); ok('desktop layout renders'); await ctx.close();
  console.log(`\n${results.length} browser checks passed`);
} catch (e) { console.error('\nFAILED:', e.message); process.exitCode = 1; }
finally { await browser.close(); server.kill(); }
