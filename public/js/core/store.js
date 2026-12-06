// localStorage wrapper that never throws (private mode, blocked storage, quota).
const mem = new Map();
export const store = {
  get(key, fallback = null) {
    try { const v = localStorage.getItem('ma:' + key); return v == null ? fallback : JSON.parse(v); }
    catch { return mem.has(key) ? mem.get(key) : fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('ma:' + key, JSON.stringify(value)); } catch { mem.set(key, value); }
  },
  del(key) { try { localStorage.removeItem('ma:' + key); } catch { /* ignore */ } mem.delete(key); },
};

// Random per-browser token used ONLY for abuse limits (the server stores a salted hash, never the token).
export function deviceToken() {
  let t = store.get('device');
  if (!t || typeof t !== 'string' || t.length < 16) {
    const b = crypto.getRandomValues(new Uint8Array(24));
    t = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    store.set('device', t);
  }
  return t;
}

// ---- visitor location (kept only in this browser; never in URLs, never stored server-side)
export const location_ = {
  get: () => store.get('loc', null),            // {lat,lng,source:'gps'|'manual', nb?:slug}
  set: (v) => store.set('loc', v),
  clear: () => store.del('loc'),
};

// ---- guest favourites / recently viewed / search history
const push = (key, item, max) => {
  const list = store.get(key, []).filter((x) => (x.id || x) !== (item.id || item));
  list.unshift(item); store.set(key, list.slice(0, max));
};
export const recent = { list: () => store.get('recent', []), add: (a) => push('recent', { id: a.id, slug: a.slug, name: a.full_name }, 12) };
export const history = {
  list: () => store.get('hist', []),
  add: (q) => push('hist', { id: JSON.stringify(q), q, at: Date.now() }, 8),
  clear: () => store.del('hist'),
};
export const guestFavs = {
  list: () => store.get('favs', []),
  has: (id) => store.get('favs', []).includes(id),
  set: (ids) => store.set('favs', [...new Set(ids)]),
};
