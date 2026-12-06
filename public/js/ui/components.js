// Reusable UI components (pure DOM, no innerHTML with data).
import { h, append } from '../core/dom.js';
import { t, loc, fmtNumber, fmtDistance, getLang } from '../core/i18n.js';
import { mediaUrl } from '../services/supabase.js';
import * as api from '../services/api.js';
import { guestFavs } from '../core/store.js';

// ------------------------------------------------------------------ icons (static trusted markup)
const I = {
  droplet: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
  zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  paint: '<path d="M4 20l4-1 9-9-3-3-9 9z"/><path d="M14 7l3 3M16 5l2-2 3 3-2 2"/>',
  saw: '<path d="M14 4l6 6-3 3-6-6z"/><path d="M13 8L4 17v3h3l9-9"/>',
  brick: '<rect x="3" y="6" width="18" height="12"/><path d="M3 12h18M9 6v6M15 12v6"/>',
  snow: '<path d="M12 2v20M4 7l16 10M20 7L4 17"/>',
  flame: '<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z"/>',
  wrench: '<path d="M14 6a4 4 0 0 0 5 5l-9 9a2 2 0 0 1-3-3l9-9a4 4 0 0 0-2-2z"/>',
  tools: '<path d="M14 6a4 4 0 0 0 5 5l-9 9a2 2 0 0 1-3-3l9-9a4 4 0 0 0-2-2z"/>',
  plug: '<path d="M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0zM12 17v5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
  grid: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',
  square: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 16l8-8"/>',
  leaf: '<path d="M5 19C5 9 11 4 20 4c0 9-5 15-15 15z"/><path d="M5 19l8-8"/>',
  sparkle: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>',
  more: '<circle cx="6" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="18" cy="12" r="1.5"/>',
  phone: '<path d="M5 4h4l2 5-2 1a11 11 0 0 0 5 5l1-2 5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
  whatsapp: '<path d="M3 21l1.6-4.6A9 9 0 1 1 8 19.4z"/><path d="M9 9c0 3 3 6 6 6l1-2-2-1-1 1a5 5 0 0 1-2-2l1-1-1-2z"/>',
  pin: '<path d="M12 22s7-6.5 7-12a7 7 0 0 0-14 0c0 5.5 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  locate: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  heart: '<path d="M12 21s-8-5-8-11a4.5 4.5 0 0 1 8-3 4.5 4.5 0 0 1 8 3c0 6-8 11-8 11z"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
  check: '<path d="M4 12l5 5L20 6"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  sliders: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  map: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  facebook: '<path d="M14 8h3V4h-3a4 4 0 0 0-4 4v3H7v4h3v6h4v-6h3l1-4h-4V8z"/>',
  instagram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.5 6.5h.01"/>',
  tiktok: '<path d="M14 3v11a4 4 0 1 1-4-4"/><path d="M14 3c0 3 2 5 5 5"/>',
  youtube: '<rect x="2" y="5" width="20" height="14" rx="4"/><path d="M10 9l5 3-5 3z"/>',
  website: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  other: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>',
  camera: '<path d="M3 8h4l2-3h6l2 3h4v12H3z"/><circle cx="12" cy="13" r="4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  flag: '<path d="M5 21V4M5 4h12l-2 4 2 4H5"/>',
  navigation: '<path d="M3 11l18-8-8 18-2-8z"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  logout: '<path d="M9 4H5v16h4M16 8l4 4-4 4M20 12H9"/>',
  up: '<path d="M6 15l6-6 6 6"/>', down: '<path d="M6 9l6 6 6-6"/>',
};

export function icon(name, size = 20) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('fill', name === 'star' ? 'currentColor' : 'none');
  s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.8');
  s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', `icon icon-${name}`);
  s.innerHTML = I[name] || I.tools; // static constants only
  return s;
}

// ------------------------------------------------------------------ small pieces
export const waLink = (phone) => 'https://wa.me/' + String(phone).replace(/\D/g, '');
export const telLink = (phone) => 'tel:' + phone;
export const mapsLink = (lat, lng) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;

export function stars(avg, count, { size = 16 } = {}) {
  if (!count) return h('span', { class: 'rating rating-none' }, t('rating.none'));
  return h('span', { class: 'rating', title: `${avg} / 5` },
    icon('star', size), h('b', null, fmtNumber(Number(avg), { minimumFractionDigits: 1, maximumFractionDigits: 1 })),
    h('span', { class: 'muted' }, `(${fmtNumber(count)})`));
}

export function starInput(name, value, onChange) {
  const wrap = h('div', { class: 'star-input', role: 'radiogroup', 'aria-label': t('criteria.' + name) });
  const paint = (v) => [...wrap.children].forEach((b, i) => b.classList.toggle('on', i < v));
  for (let i = 1; i <= 5; i++) {
    wrap.append(h('button', { type: 'button', role: 'radio', 'aria-checked': String(i === value), 'aria-label': String(i),
      onClick: () => { value = i; paint(i); onChange(i); } }, icon('star', 26)));
  }
  paint(value || 0);
  return wrap;
}

export function avatar(a, size = 56) {
  const url = a.avatar_path ? mediaUrl(a.avatar_path) : '';
  return url
    ? h('img', { class: 'avatar', src: url, alt: '', width: size, height: size, loading: 'lazy', decoding: 'async', style: `width:${size}px;height:${size}px` })
    : h('span', { class: 'avatar avatar-ph', style: `width:${size}px;height:${size}px` }, [...(a.full_name || '?')][0]);
}

export const badge = (text, kind = '') => h('span', { class: 'badge ' + kind }, text);

export function verifiedBadge() {
  return h('span', { class: 'badge badge-ok', title: t('badge.verified_hint') }, icon('shield', 14), t('badge.verified'));
}

export function categoryIcon(c) { return icon(c.icon || 'tools', 26); }

// ------------------------------------------------------------------ favourites (guest → localStorage, signed in → DB)
export async function toggleFav(id) {
  const session = await api.auth.session().catch(() => null);
  const has = session ? (await api.favIds()).includes(id) : guestFavs.has(id);
  if (session) { has ? await api.favRemove(id) : await api.favAdd(id); }
  else guestFavs.set(has ? guestFavs.list().filter((x) => x !== id) : [...guestFavs.list(), id]);
  return !has;
}

export function favButton(id, initial) {
  const b = h('button', { type: 'button', class: 'icon-btn fav' + (initial ? ' on' : ''), 'aria-pressed': String(!!initial), 'aria-label': t('fav.toggle') }, icon('heart', 20));
  b.addEventListener('click', async (e) => {
    e.preventDefault(); e.stopPropagation();
    try { const on = await toggleFav(id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); toast(t(on ? 'fav.added' : 'fav.removed')); }
    catch (err) { toast(t(err.key || 'err.generic'), 'error'); }
  });
  return b;
}

// ------------------------------------------------------------------ artisan card
export function artisanCard(a, { favs = [] } = {}) {
  const spec = a.specialties?.[0] ? loc(a.specialties[0], 'name') : loc({ name_ar: a.category_name_ar, name_fr: a.category_name_fr }, 'name');
  const nb = loc({ name_ar: a.neighborhood_name_ar, name_fr: a.neighborhood_name_fr }, 'name');
  const href = `/artisan/${a.slug}`;
  const photos = (a.photos || []).slice(0, 3);
  return h('article', { class: 'card artisan-card' + (a.is_sponsored ? ' sponsored' : ''), dataset: { id: a.id } },
    a.is_sponsored && badge(t('badge.sponsored'), 'badge-sponsor'),
    h('a', { href, 'data-link': '', class: 'card-link', 'aria-label': a.full_name },
      h('div', { class: 'card-head' },
        avatar(a),
        h('div', { class: 'card-title' },
          h('h3', null, a.full_name, a.is_verified && h('span', { class: 'v-dot', title: t('badge.verified_hint') }, icon('shield', 16))),
          h('p', { class: 'muted' }, [spec, nb].filter(Boolean).join(' · ')),
          h('div', { class: 'meta' }, stars(a.rating_avg, a.rating_count),
            a.distance_m != null && a.has_origin && h('span', { class: 'dist' }, icon('pin', 14), fmtDistance(a.distance_m)),
            a.service_type !== 'fixed' && h('span', { class: 'chip chip-sm' }, t('service.' + a.service_type))))),
      photos.length > 0 && h('div', { class: 'photo-strip' }, photos.map((p) =>
        h('img', { src: mediaUrl(p), alt: '', loading: 'lazy', decoding: 'async', width: 160, height: 120 })))),
    h('div', { class: 'card-actions' },
      h('a', { class: 'btn btn-primary btn-sm', href: telLink(a.phone), onClick: () => api.trackContact(a.id, 'call') }, icon('phone', 18), t('action.call')),
      a.whatsapp && h('a', { class: 'btn btn-wa btn-sm', href: waLink(a.whatsapp), target: '_blank', rel: 'noopener noreferrer', onClick: () => api.trackContact(a.id, 'whatsapp') }, icon('whatsapp', 18), t('action.whatsapp')),
      h('a', { class: 'btn btn-ghost btn-sm', href, 'data-link': '' }, t('action.profile')),
      favButton(a.id, favs.includes(a.id))));
}

export const skeletonCards = (n = 3) => h('div', { class: 'stack', 'aria-busy': 'true', 'aria-label': t('common.loading') },
  Array.from({ length: n }, () => h('div', { class: 'card skeleton' })));

export const empty = (title, text, action) => h('div', { class: 'empty' }, icon('search', 36), h('h3', null, title), text && h('p', { class: 'muted' }, text), action);

export function errorState(err, retry) {
  return h('div', { class: 'empty error' }, h('h3', null, t(err?.key || 'err.generic')),
    retry && h('button', { class: 'btn btn-ghost', onClick: retry }, t('common.retry')));
}

// ------------------------------------------------------------------ toast / sheet / confirm
let toastBox;
export function toast(msg, kind = 'ok') {
  toastBox ??= document.body.appendChild(h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }));
  const el = h('div', { class: 'toast ' + kind }, msg);
  toastBox.append(el);
  setTimeout(() => el.remove(), 3800);
}

export function openSheet(title, content, { onClose } = {}) {
  const prev = document.activeElement;
  const close = () => { overlay.remove(); document.removeEventListener('keydown', esc); document.body.classList.remove('no-scroll'); prev?.focus?.(); onClose?.(); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  const overlay = h('div', { class: 'overlay', onClick: (e) => { if (e.target === overlay) close(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'sheet-head' }, h('h2', null, title), h('button', { class: 'icon-btn', 'aria-label': t('common.close'), onClick: close }, icon('x'))),
      h('div', { class: 'sheet-body' }, content)));
  document.body.append(overlay); document.body.classList.add('no-scroll');
  document.addEventListener('keydown', esc);
  overlay.querySelector('button, input, select, textarea, a')?.focus();
  return { close };
}

export function confirmDialog(message, okLabel = t('common.confirm')) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); sheet.close(); } };
    const sheet = openSheet(message, h('div', { class: 'row end' },
      h('button', { class: 'btn btn-ghost', onClick: () => finish(false) }, t('common.cancel')),
      h('button', { class: 'btn btn-primary', onClick: () => finish(true) }, okLabel)), { onClose: () => finish(false) });
  });
}

// ------------------------------------------------------------------ form helpers
export function field(label, control, { hint, error, id } = {}) {
  const fid = id || 'f' + Math.random().toString(36).slice(2, 8);
  if (control.tagName && !control.id) control.id = fid;
  return h('div', { class: 'field' }, h('label', { for: control.id || fid }, label),
    control, hint && h('small', { class: 'muted' }, hint), h('small', { class: 'error-text', role: 'alert' }, error || ''));
}
export const setFieldError = (control, msg) => {
  const f = control.closest('.field'); if (!f) return;
  f.querySelector('.error-text').textContent = msg || ''; control.setAttribute('aria-invalid', msg ? 'true' : 'false');
};

export function select(options, value, props = {}) {
  const s = h('select', { class: 'select', ...props });
  for (const o of options) s.append(h('option', { value: o.value, selected: String(o.value) === String(value ?? '') }, o.label));
  return s;
}

export function busy(btn, fn) {
  return async (...args) => {
    if (btn.disabled) return;
    btn.disabled = true; btn.classList.add('loading');
    try { return await fn(...args); } finally { btn.disabled = false; btn.classList.remove('loading'); }
  };
}

export { h, append, getLang };
