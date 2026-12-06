// Centralised translations. All UI text lives in /locales/{ar,fr}.json.
import { store } from './store.js';

export const LANGS = { ar: { dir: 'rtl', label: 'العربية' }, fr: { dir: 'ltr', label: 'Français' } };
const dicts = {};
let lang = 'ar';
const listeners = new Set();

export async function initI18n() {
  const q = new URLSearchParams(location.search).get('lang');
  const chosen = LANGS[q] ? q : store.get('lang') || 'ar'; // Arabic is the default language
  await load('ar'); // fallback dictionary
  await setLang(LANGS[chosen] ? chosen : 'ar', { silent: true });
}

async function load(l) {
  if (dicts[l]) return;
  const res = await fetch(`/locales/${l}.json`);
  dicts[l] = await res.json();
}

export async function setLang(l, { silent = false } = {}) {
  if (!LANGS[l]) return;
  await load(l);
  lang = l;
  store.set('lang', l);
  const root = document.documentElement;
  root.lang = l;
  root.dir = LANGS[l].dir;
  if (!silent) listeners.forEach((fn) => fn(l));
}

export const getLang = () => lang;
export const onLang = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

export function t(key, vars) {
  let s = dicts[lang]?.[key] ?? dicts.ar?.[key] ?? key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
  return s;
}

/** Pick the localized column of a DB row: loc(row,'name') → row.name_ar | row.name_fr */
export function loc(row, base) {
  if (!row) return '';
  return row[`${base}_${lang}`] || row[`${base}_ar`] || row[`${base}_fr`] || '';
}

export function fmtNumber(n, opts) {
  return new Intl.NumberFormat(lang === 'ar' ? 'ar-MA-u-nu-latn' : 'fr-MA', opts).format(n);
}
export function fmtDate(d) {
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-MA-u-nu-latn' : 'fr-MA', { dateStyle: 'medium' }).format(new Date(d));
}
export function fmtDistance(m) {
  if (m == null) return '';
  return m < 1000 ? t('unit.m', { n: fmtNumber(Math.max(50, Math.round(m / 50) * 50)) }) : t('unit.km', { n: fmtNumber(m / 1000, { maximumFractionDigits: 1 }) });
}
