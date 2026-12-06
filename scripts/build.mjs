// Build step for Cloudflare Pages (or any static host).
//   Build command:   node scripts/build.mjs
//   Output directory: public
// Reads PUBLIC environment variables and writes public/config.js (+ optional sitemap.xml).
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const key = process.env.SUPABASE_ANON_KEY || '';
const site = (process.env.SITE_URL || '').replace(/\/+$/, '');

if (/service_role/i.test(key) || (key.split('.')[1] && safeRole(key) === 'service_role')) {
  console.error('Refusing to build: SUPABASE_ANON_KEY looks like a service_role key. Use the anon/public key.');
  process.exit(1);
}
if (!url || !key) console.warn('WARNING: SUPABASE_URL / SUPABASE_ANON_KEY not set — the site will show a setup screen.');

writeFileSync(join(root, 'config.js'),
  `window.__APP_CONFIG__ = ${JSON.stringify({ supabaseUrl: url, supabaseAnonKey: key, siteUrl: site })};\n`);
console.log('wrote public/config.js');

// Optional sitemap (needs SITE_URL + reachable Supabase). A failure never breaks the build.
if (site && url && key) {
  try {
    const r = await fetch(`${url}/rest/v1/artisans?select=slug,updated_at&status=eq.approved&order=updated_at.desc&limit=5000`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    const rows = r.ok ? await r.json() : [];
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const urls = [`${site}/`, `${site}/search`, ...rows.map((a) => `${site}/artisan/${a.slug}`)];
    writeFileSync(join(root, 'sitemap.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
      urls.map((u) => `  <url><loc>${esc(u)}</loc></url>`).join('\n') + `\n</urlset>\n`);
    writeFileSync(join(root, 'robots.txt'), `User-agent: *\nDisallow: /admin\nSitemap: ${site}/sitemap.xml\n`);
    console.log(`wrote sitemap.xml (${urls.length} urls)`);
  } catch (e) { console.warn('sitemap skipped:', e.message); }
}

function safeRole(jwt) {
  try { return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).role; } catch { return ''; }
}
