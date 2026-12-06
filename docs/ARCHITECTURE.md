# Architecture — Meknes Artisans Directory

## 1. Key decisions

| Decision | Why |
|---|---|
| **Static SPA, vanilla ES modules, no framework, no bundler** | Most visitors are on Android with weak data. No toolchain to break, tiny payload, deploys as plain files. Runtime libraries: `supabase-js` and Leaflet (pinned CDN versions). |
| **Supabase: Postgres + PostGIS + Auth + Storage + RLS** | As specified. Authorization lives in the database, so the public anon key is safe in the browser. The service-role key is never used by the frontend; `scripts/build.mjs` refuses to build if given one. |
| **Rules that must not be forgeable are SQL functions (`SECURITY DEFINER`)** | Search/ranking, registration, reviews, service-request codes, reports, tracking and admin actions run in the database with explicit checks. The browser cannot write review scores, verification flags, statuses or ratings. |
| **Visitors never need an account** | Browsing, calling, WhatsApp, reviewing and reporting are open. Accounts exist for artisans, admins and optional favourites sync. Abuse limits use a salted hash of a random per-browser token (the token itself is never stored). |
| **Straight-line distance on `geography` + GiST** | Meets the MVP requirement. `distance_m` is the contract between SQL and UI, so road distance or ETA can replace it later without UI changes. |
| **Visitor coordinates are never stored** | Rounded to ~100 m in the browser, sent only as RPC arguments, kept in `localStorage`, never placed in a URL (links are safe to share). |
| **Mobile-only artisans are anchored to their neighborhood centroid** | Their home/base is never exposed. Only artisans with a workshop (fixed/both) are placed at the workshop. |
| **i18n: JSON dictionaries + `name_ar/name_fr` columns** | Arabic default (RTL), French (LTR). All CSS uses logical properties, so the layout mirrors with `dir`. User-written text stays in its original language. |

## 2. Layout

```
public/                      static site (deploy this folder)
  index.html  sw.js  manifest.webmanifest  _redirects  _headers
  config.js                  generated at build time (public values only)
  css/styles.css             design system (tokens, components, RTL-safe)
  locales/{ar,fr}.json       all UI text (384 keys, parity enforced by tests)
  js/core/      dom (safe builder, no innerHTML path) · i18n · router · store · validate
  js/services/  supabase (client) · api (ALL data access) · geo · media (image pipeline)
  js/ui/        components · layout · map (Leaflet, lazy) · locationControl
  js/pages/     home · search · profile · login · register · account · favorites · notfound · admin/*
supabase/migrations/         001 schema · 002 functions · 003 RLS · 004 storage · 005 seed · 006 hardening · 007 neighborhoods
scripts/                     build.mjs (config + sitemap) · dev-server.mjs
tests/                       unit/i18n (node:test) · SQL suite on real PostgreSQL · browser suite (Playwright)
```
Dependency direction: `pages → ui → services/api → services/supabase`. Pages never call Supabase directly.

## 3. Roles & permissions

| Role | Source | Can |
|---|---|---|
| Visitor | no session | Read approved artisans, search, read published reviews; submit reviews, reports, service-request codes, contact tracking (rate-limited) |
| Artisan | `artisans.user_id = auth.uid()` | Edit own profile, upload photos, manage own links, see own 30-day stats, confirm job codes. Cannot change status, badges, ratings, slug, category (DB trigger + RLS) |
| Moderator | `admin_users.role = 'moderator'` | Moderate photos, links, reviews, reports (read all) |
| Super admin | `admin_users.role = 'super'` | Everything: approve/reject/suspend/archive artisans, add artisans, categories/specialties/neighborhoods, ranking settings |

## 4. Data model

```
auth.users ─1:1─ users          auth.users ─0..1─ admin_users(role)
cities ─< neighborhoods(geog, radius_m)
categories ─< specialties
artisans(owner user_id, status, service_type, flags, rating counters)
   ├─< artisan_categories (one is_primary)   ├─< artisan_specialties
   ├─< artisan_locations (WORKSHOP point)    ├─< service_areas (COVERAGE: neighborhood OR radius)
   ├─< artisan_projects ─< artisan_photos    ├─< social_links (unverified/verified/flagged)
   ├─< service_requests (6-digit code) ─0..1─ reviews ─< review_criteria(4 scores)
   └─< favorites · reports(review|artisan|photo|link) · contact_events(channel counts only)
settings (public ranking weights) · rate_events · app_secrets (device-hash salt, no client access)
```
UUID primary keys, FK constraints, `created_at/updated_at`, GiST indexes on all geography columns, GIN trigram index for name search/duplicate detection, unique normalized phone, soft deletion (`status='archived'`, `deleted_at`). Reviews are hidden, not deleted.

## 5. Search & ranking (`search_artisans`)

1. Candidates: approved artisans whose anchor is within the radius **or** mobile/both artisans whose coverage includes the visitor (covered neighborhood, or within their service radius).
2. Filters: category, specialty, artisan neighborhood, minimum rating, service type.
3. Score = weighted sum, weights in the **public** `settings.ranking` row (seed values): distance 0.35 · rating 0.25 · review volume 0.10 · completeness 0.10 · verified badge 0.10 · featured 0.10.
   - rating uses Bayesian smoothing toward a neutral prior (mean 3.5, weight 5): a new artisan is **not** given a high reputation, and shows "no reviews yet", never a fabricated rating;
   - verified reviews count more than unverified ones in the aggregate.
4. Sorts: `relevance` (score), `nearest`, `rated`, `reviewed`, `recent`. Pagination: `limit`/`offset`.
5. `is_sponsored` is returned and rendered as a "Sponsored" label; it does **not** affect rank (reserved for later paid listings).

## 6. Review verification (nothing is falsely "verified")

1. A visitor taps "I contacted this artisan" → `create_service_request` returns a 6-digit code (stored only for that artisan; 3/day per device).
2. After the job the visitor gives the code to the artisan, who enters it in the dashboard → `confirm_service_request` marks it `completed`.
3. The visitor submits the review with the code → `submit_review` sets `verified = true` **only** if that code belongs to a completed request for that artisan and is unused (one review per request).
4. Reviews without a valid code are stored as **unverified**, labelled so, and by default held for moderator approval (`review_policy`). One unverified review per device/artisan per 30 days; artisans cannot review themselves or request codes from themselves.
5. Overall rating = weights in `settings.review_weights` (40/25/20/15) computed in SQL. Visitors can report any review; moderators hide it, and counters update automatically.

## 7. Security model

RLS on every table, explicit `GRANT`s (anon cannot read `reports`, `rate_events`, `app_secrets`, private columns). Guard triggers stop owners escalating (status, badges, rating counters, photo status/paths, link status). Media paths are constrained to `<artisan_id>/…` and path-safe. Storage bucket restricts MIME types and size. Frontend builds DOM with text nodes only (no `innerHTML` with data), external links use `rel="noopener noreferrer nofollow ugc"`, URLs are validated per platform on both sides, CSP in `public/_headers`. Rate limits are enforced in SQL per hashed subject.

## 8. Risks

| Risk | Mitigation / status |
|---|---|
| SMS OTP needs a paid provider | Supported by the login page and a `require_phone_verification` setting (off by default). Not exercised here — needs your provider keys. |
| SPA SEO | Per-profile `<title>`, JSON-LD and generated `sitemap.xml`; crawlers must execute JS. Pre-rendering (e.g. Cloudflare Worker) is the next step if SEO becomes critical. |
| Anonymous endpoints can be hit by bots | Per-device SQL limits help but a determined attacker can rotate tokens; add Cloudflare rate limiting/Turnstile if abused. |
| Neighborhood coordinates are approximate | Editable in Admin → Neighborhoods (must be verified before launch). |
| Public media bucket | Files are served by unguessable UUID paths and the bucket cannot be listed anonymously, but a pending photo is fetchable by anyone who knows its URL until it is rejected/deleted. |
