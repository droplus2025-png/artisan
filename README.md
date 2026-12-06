# حرفيو مكناس · Artisans de Meknès

Location-based artisan directory for Meknes (Arabic RTL default, French LTR), built on Supabase (PostgreSQL + PostGIS + Auth + Storage + RLS) with a static, dependency-free frontend. Design and decisions: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

**Features:** nearby search ranked by a transparent, admin-editable score · GPS or manual neighborhood (works with GPS denied) · category/specialty/distance/rating/service-type filters · list + map · artisan profiles with portfolio, social links, call/WhatsApp/directions · verified-vs-unverified reviews with weighted criteria · artisan registration (3 mobile-first steps, client-side image compression) · artisan dashboard (status, 30-day stats, job-code confirmation, photos, links) · admin dashboard (approve/reject/suspend, add/edit, duplicates, photo/link/review/report moderation, categories & specialties, neighborhoods, ranking settings) · favourites, recently viewed, search history (local) · PWA · SEO (JSON-LD, sitemap).

## 1. Requirements
Node ≥ 18 (only for the build/dev scripts and tests — the site itself needs no build tooling), a free [Supabase](https://supabase.com) project, optionally a Cloudflare account.

## 2. Supabase setup
1. Create a project (choose the region closest to Morocco, e.g. Frankfurt/Paris).
2. **SQL Editor → run the files in `supabase/migrations/` in order**: `001_schema` → `002_functions` → `003_rls` → `004_storage` → `005_seed` → `006_hardening` → `007_neighborhood_points` (or `supabase db push` with the CLI). PostGIS, pg_trgm and pgcrypto are enabled by `001`.
3. **Authentication → Providers**: keep *Email* enabled. For phone verification (optional) enable *Phone* and configure an SMS provider (Twilio, MessageBird…); then set `require_phone_verification` to on in Admin → Settings.
4. **Authentication → URL configuration**: set *Site URL* to your production URL and add `http://localhost:8788` to redirect URLs for development. Consider enabling email confirmation.
5. **Project Settings → API**: copy the *Project URL* and the **anon/public** key. **Never** use or publish the `service_role` key (the build script refuses it).
6. Storage bucket `artisan-media` is created by `004` (public read, 2 MB, JPEG/PNG/WebP). Check it under Storage.

## 3. Run locally
```bash
export SUPABASE_URL="https://xxxx.supabase.co"
export SUPABASE_ANON_KEY="eyJ..."          # anon key only
npm run dev                                 # writes public/config.js, serves http://localhost:8788
```
Without those variables the site shows a setup screen instead of failing silently. See `.env.example`.

## 4. Deploy (Cloudflare Pages)
Connect the Git repo (or upload the folder) → **Build command** `node scripts/build.mjs` · **Output directory** `public` · **Environment variables** `SUPABASE_URL`, `SUPABASE_ANON_KEY`, optional `SITE_URL` (e.g. `https://artisans.example.ma`, enables `sitemap.xml`/`robots.txt`). `_redirects` provides the SPA fallback and `_headers` the security headers/CSP. Any static host works the same way.

## 5. Create the first administrator
Register normally on the site (email + password), then in the SQL editor:
```sql
insert into public.admin_users (user_id, role)
select id, 'super' from auth.users where email = 'you@example.com';
```
Sign in again; an *Administration* link appears. `super` can do everything; `moderator` can moderate photos, links, reviews and reports but cannot change artisan status or settings. Add moderators the same way with role `'moderator'`.

## 6. Administrator guide
- **Artisans**: filter by status, search name/phone. *Approve / Reject / Suspend / Reactivate / Archive* (reject and suspend ask for a reason, shown to the artisan). Toggle *verified badge*, *featured*, *phone verified*. *Duplicates* shows same-phone and similar-name profiles. *Add artisan* creates an approved profile with no owner (they cannot log in or confirm job codes — you can hand over later by setting `user_id` in SQL). Admin-created artisans have no photos until an owner uploads them.
- **Photos / Links**: approve or reject; verify or flag social links. Edited links return to *unverified*.
- **Reviews / Reports**: unverified reviews wait for approval by default (Settings → toggle). Hiding a review updates ratings instantly. Reports on reviews can be resolved with *Hide review*.
- **Categories & specialties**: add, rename (AR/FR), disable, reorder with arrows, delete when unused — no code change needed. **Neighborhoods**: name, coordinates, radius. *Seeded coordinates are approximate — verify them before launch.*
- **Settings**: ranking weights (public, applied immediately), review criterion weights, search radius defaults, review policy, phone-verification requirement.

## 7. Tests
```bash
npm test                                    # i18n parity + every key used in code + validation (12 tests)
npm run test:sql                            # applies all migrations to a throwaway PostgreSQL and runs RLS/RPC tests (needs local postgres binaries)
node tests/e2e.mjs                          # Playwright browser checks (AR/FR, mobile, GPS granted/denied, XSS, protected routes)
```
**Manual checklist before launch** (these need your real Supabase project): register an artisan with photos on a real Android phone → approve it in admin → search from outside/inside the radius → request a code, confirm it as the artisan, post a verified review → post an unverified review and moderate it → report a review → reject a photo → disable a category → switch language on `/search?...` → deny and allow GPS → install as PWA → verify `anon` cannot read `reports` (`curl $URL/rest/v1/reports -H "apikey: $ANON"` must be denied).

## 8. Backups & recovery
Supabase Pro includes daily backups/PITR; on the free plan schedule `pg_dump` (e.g. GitHub Action with the DB connection string as a secret) and export the `artisan-media` bucket periodically. Rate-limit/event tables are disposable; `purge` of old `contact_events`/`rate_events` can be scheduled with `pg_cron`.

## 9. Known limitations (honest list)
- **Verified against real PostgreSQL but not real PostGIS or a live Supabase project.** The sandbox had no PostGIS; `tests/pg-shim.sql` emulates `geography` with haversine. Distance maths and RLS logic are tested; GiST index plans, phone OTP, email confirmation, storage policies and real image upload are **not** exercised and must be run through the checklist above.
- Map tiles/Leaflet were not rendered in tests (offline); the map view degrades to a message if Leaflet can't load. OpenStreetMap's public tile server has a fair-use policy — switch to a tile provider if traffic grows.
- SMS OTP is wired (login page + setting) but untested without a provider.
- Home "featured" is chosen from the top-ranked results, not a dedicated query.
- SPA SEO relies on crawlers executing JavaScript; no server-side rendering.
- Owners can add themselves to extra categories/specialties without re-approval; admins review at moderation time.
- Anonymous abuse limits are per device token; a determined bot can rotate tokens — add Cloudflare rate limiting/Turnstile if needed.
- Supabase-js and Leaflet load from CDNs (pinned versions, no SRI hash). Vendor them into `public/vendor/` for full control.
- Neighborhood seed coordinates are approximate.

## 10. Suggested next steps
Road distance/ETA (OSRM/Mapbox) behind the same `distance_m` field · Cloudflare Turnstile on review/report · server-side rendering or pre-rendered profile pages · WhatsApp Business notifications for new requests · artisan analytics charts · paid sponsored listings (the `is_sponsored` flag and UI label already exist) · more cities (`cities` table is ready) · automated SQL tests in CI against a `postgis/postgis` container.
