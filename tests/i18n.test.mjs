import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ar = JSON.parse(readFileSync(join(root, 'public/locales/ar.json'), 'utf8'));
const fr = JSON.parse(readFileSync(join(root, 'public/locales/fr.json'), 'utf8'));
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : []; });
const files = walk(join(root, 'public/js'));
const src = files.map((f) => readFileSync(f, 'utf8')).join('\n');

test('ar and fr have identical keys', () => {
  assert.deepEqual(Object.keys(ar).sort(), Object.keys(fr).sort());
});
test('no empty translations; placeholders match', () => {
  for (const k of Object.keys(ar)) {
    assert.ok(ar[k].trim() && fr[k].trim(), `empty: ${k}`);
    const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
    assert.equal(ph(ar[k]), ph(fr[k]), `placeholder mismatch: ${k}`);
  }
});
test('every static t("key") used in code exists', () => {
  const missing = new Set();
  for (const m of src.matchAll(/\bt\(\s*'([a-z_]+(?:\.[a-z_0-9]+)+)'(?!\s*\+)/g)) if (!(m[1] in ar)) missing.add(m[1]);
  assert.deepEqual([...missing], []);
});
test('every dynamic t("prefix." + x) prefix has translations', () => {
  const missing = new Set();
  for (const m of src.matchAll(/\bt\(\s*'([a-z_]+\.(?:[a-z_]+_)?)'\s*\+/g)) if (!Object.keys(ar).some((k) => k.startsWith(m[1]))) missing.add(m[1]);
  assert.deepEqual([...missing], []);
});
test('dynamic keys used by pages resolve for all enumerated values', () => {
  const need = {
    'status.': ['pending', 'approved', 'rejected', 'suspended', 'archived'], 'media.': ['pending', 'approved', 'rejected'], 'link.': ['unverified', 'verified', 'flagged'],
    'req.': ['open', 'completed', 'cancelled'], 'service.': ['fixed', 'mobile', 'both'], 'platform.': ['facebook', 'instagram', 'tiktok', 'youtube', 'website', 'other'],
    'criteria.': ['quality', 'punctuality', 'behavior', 'value'], 'report.': ['spam', 'fake', 'offensive', 'wrong_info', 'other'],
    'acct.ev_': ['profile_view', 'call', 'whatsapp', 'directions', 'social'], 'acct.status_': ['pending', 'approved', 'rejected', 'suspended', 'archived'],
    'admin.target_': ['review', 'artisan', 'photo', 'link'], 'reg.step_': ['1', '2', '3'], 'search.view_': ['list', 'map'],
  };
  for (const [p, vals] of Object.entries(need)) for (const v of vals) assert.ok(p + v in ar, `missing ${p}${v}`);
});
test('every error code raised by the database has a translation', () => {
  const sql = readdirSync(join(root, 'supabase/migrations')).map((f) => readFileSync(join(root, 'supabase/migrations', f), 'utf8')).join('\n');
  const codes = new Set([...sql.matchAll(/raise exception '([a-z_]+)'/g)].map((m) => m[1]));
  const missing = [...codes].filter((c) => !('err.' + c in ar));
  assert.deepEqual(missing, []);
});

test('every namespaced string literal (incl. ternaries) is a real key', () => {
  const ns = new Set(Object.keys(ar).map((k) => k.split('.')[0]));
  const missing = new Set();
  for (const m of src.matchAll(/'([a-z]+)\.([a-z_0-9]+)'/g)) {
    if (ns.has(m[1]) && !(m[0].slice(1, -1) in ar) && !/\.(js|json|css)$/.test(m[0])) missing.add(m[0].slice(1, -1));
  }
  // prefixes ending in "_" are built dynamically and verified above
  assert.deepEqual([...missing].filter((k) => !k.endsWith('_')), []);
});
