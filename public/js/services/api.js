// Data-access layer. Pages never talk to Supabase directly; they call these functions.
// Every business rule is enforced in the database (RLS + RPC); this layer only shapes calls.
import { sb } from './supabase.js';
import { deviceToken } from '../core/store.js';

/** Turn a Supabase/PostgREST error into an Error whose .key is an i18n key. */
function fail(error) {
  const msg = String(error?.message || '').trim();
  const e = new Error(msg);
  if (/^[a-z_]+$/.test(msg)) e.key = 'err.' + msg;
  else if (error?.code === '42501' || /row-level security|permission denied/i.test(msg)) e.key = 'err.forbidden';
  else if (error?.code === '23505') e.key = 'err.duplicate';
  else if (/Failed to fetch|NetworkError|network/i.test(msg)) e.key = 'err.network';
  else if (/Invalid login credentials/i.test(msg)) e.key = 'err.invalid_credentials';
  else if (/already registered/i.test(msg)) e.key = 'err.email_taken';
  else if (/rate limit|too many/i.test(msg)) e.key = 'err.rate_limited';
  else e.key = 'err.generic';
  return e;
}
const ok = ({ data, error }) => { if (error) throw fail(error); return data; };
const rpc = (fn, args) => sb().rpc(fn, args).then(ok);

// ---------------------------------------------------------------- reference data
let refCache = null;
export async function loadRef(force = false) {
  if (refCache && !force) return refCache;
  const c = sb();
  const [cats, specs, nbs, settings] = await Promise.all([
    c.from('categories').select('*').order('sort_order').then(ok),
    c.from('specialties').select('*').order('sort_order').then(ok),
    c.from('neighborhoods').select('id,slug,name_ar,name_fr,radius_m,is_active,city_id').order('name_fr').then(ok),
    c.from('settings').select('key,value').then(ok),
  ]);
  const pts = Object.fromEntries((await c.rpc('neighborhood_points').then(ok)).map((n) => [n.id, n]));
  refCache = {
    categories: cats.filter((x) => x.is_active),
    specialties: specs.filter((x) => x.is_active),
    neighborhoods: nbs.filter((x) => x.is_active).map((n) => ({ ...n, lat: pts[n.id]?.lat, lng: pts[n.id]?.lng })),
    allCategories: cats, allSpecialties: specs, allNeighborhoods: nbs,
    settings: Object.fromEntries(settings.map((s) => [s.key, s.value])),
  };
  return refCache;
}
export const invalidateRef = () => { refCache = null; };

// ---------------------------------------------------------------- public discovery
export function searchArtisans(p = {}) {
  return rpc('search_artisans', {
    p_lat: p.lat ?? null, p_lng: p.lng ?? null, p_radius_m: p.radius ?? null,
    p_category: p.category || null, p_specialty: p.specialty || null, p_neighborhood: p.neighborhood || null,
    p_min_rating: p.minRating || 0, p_service_type: p.serviceType || null,
    p_sort: p.sort || 'relevance', p_limit: p.limit || 20, p_offset: p.offset || 0,
  });
}
export const getProfile = (slug) => rpc('get_artisan_profile', { p_slug: slug });

export function trackContact(id, channel) {
  sb().rpc('track_contact', { p_artisan: id, p_channel: channel, p_device: deviceToken() }).then(() => {}, () => {});
}
export const requestService = (id) => rpc('create_service_request', { p_artisan: id, p_device: deviceToken() });
export const submitReview = (r) => rpc('submit_review', {
  p_artisan: r.artisan, p_ratings: r.ratings, p_comment: r.comment || null, p_author: r.author || null,
  p_code: r.code || null, p_device: deviceToken(),
});
export const submitReport = (type, id, reason, details) =>
  rpc('submit_report', { p_type: type, p_target: id, p_reason: reason, p_details: details || null, p_device: deviceToken() });

// ---------------------------------------------------------------- auth
export const auth = {
  session: async () => (await sb().auth.getSession()).data.session,
  onChange: (fn) => sb().auth.onAuthStateChange((_e, s) => fn(s)),
  signUp: (email, password) => sb().auth.signUp({ email, password }).then(ok),
  signIn: (email, password) => sb().auth.signInWithPassword({ email, password }).then(ok),
  signOut: () => sb().auth.signOut(),
  sendOtp: (phone) => sb().auth.signInWithOtp({ phone }).then(ok),
  verifyOtp: (phone, token) => sb().auth.verifyOtp({ phone, token, type: 'sms' }).then(ok),
  async role() {
    const s = await this.session();
    if (!s) return null;
    const { data } = await sb().from('admin_users').select('role').eq('user_id', s.user.id).maybeSingle();
    return data?.role || null;
  },
};

// ---------------------------------------------------------------- artisan self-service
export const registerArtisan = (payload) => rpc('register_artisan', { p_payload: payload });

export async function myArtisan() {
  const s = await auth.session();
  if (!s) return null;
  return sb().from('artisans').select('*').eq('user_id', s.user.id).neq('status', 'archived').maybeSingle().then(ok);
}
export const updateArtisan = (id, patch) => sb().from('artisans').update(patch).eq('id', id).then(ok);
export const myStats = () => rpc('my_artisan_stats');
export const myRequests = () => rpc('my_service_requests');
export const confirmRequest = (code) => rpc('confirm_service_request', { p_code: code });

export const myPhotos = (id) => sb().from('artisan_photos').select('*').eq('artisan_id', id).order('created_at', { ascending: false }).then(ok);
export const addPhoto = (row) => sb().from('artisan_photos').insert(row).then(ok);
export async function deletePhoto(photo) {
  await sb().from('artisan_photos').delete().eq('id', photo.id).then(ok);
  await sb().storage.from('artisan-media').remove([photo.storage_path, photo.thumb_path]);
}
export async function uploadMedia(path, blob) {
  const { error } = await sb().storage.from('artisan-media').upload(path, blob, { contentType: blob.type, upsert: false, cacheControl: '31536000' });
  if (error) throw fail(error);
}
export const myLinks = (id) => sb().from('social_links').select('*').eq('artisan_id', id).order('created_at').then(ok);
export const addLink = (row) => sb().from('social_links').insert(row).then(ok);
export const deleteLink = (id) => sb().from('social_links').delete().eq('id', id).then(ok);

// ---------------------------------------------------------------- favourites (signed-in users; guests use localStorage)
export async function favIds() {
  const s = await auth.session(); if (!s) return null;
  return (await sb().from('favorites').select('artisan_id').then(ok)).map((r) => r.artisan_id);
}
export async function favAdd(id) { const s = await auth.session(); return sb().from('favorites').upsert({ user_id: s.user.id, artisan_id: id }).then(ok); }
export const favRemove = (id) => sb().from('favorites').delete().eq('artisan_id', id).then(ok);
export async function artisansByIds(ids) {
  if (!ids.length) return [];
  const rows = await sb().from('artisans')
    .select('id,slug,full_name,avatar_path,phone,whatsapp,service_type,rating_sum,rating_count,verified_review_count,is_verified,neighborhood:neighborhoods!neighborhood_id(name_ar,name_fr)')
    .in('id', ids).eq('status', 'approved').then(ok);
  return rows.map((r) => ({
    ...r, neighborhood_name_ar: r.neighborhood?.name_ar, neighborhood_name_fr: r.neighborhood?.name_fr,
    rating_avg: r.rating_count ? r.rating_sum / r.rating_count : null, specialties: [], photos: [], distance_m: null,
  }));
}

// ---------------------------------------------------------------- administration
export const admin = {
  stats: () => rpc('admin_stats'),
  artisans: ({ status, q, page = 0, size = 25 }) => {
    let qy = sb().from('artisans')
      .select('id,slug,full_name,phone,status,status_reason,needs_review,is_verified,is_featured,phone_verified,created_at,neighborhood:neighborhoods!neighborhood_id(name_ar,name_fr),cats:artisan_categories(is_primary,category:categories(name_ar,name_fr))', { count: 'exact' })
      .order('created_at', { ascending: false }).range(page * size, page * size + size - 1);
    if (status) qy = qy.eq('status', status);
    if (q) { const s = q.replace(/[%,()*]/g, ' ').trim(); if (s) qy = qy.or(`full_name.ilike.%${s}%,phone.ilike.%${s}%`); }
    return qy.then(({ data, error, count }) => { if (error) throw fail(error); return { rows: data, count }; });
  },
  artisan: (id) => sb().from('artisans').select('*').eq('id', id).single().then(ok),
  setStatus: (id, status, reason) => rpc('admin_set_artisan_status', { p_id: id, p_status: status, p_reason: reason || null }),
  setFlags: (id, patch) => sb().from('artisans').update(patch).eq('id', id).then(ok),
  create: (payload) => rpc('admin_create_artisan', { p_payload: payload }),
  duplicates: (id) => rpc('admin_possible_duplicates', { p_id: id }),
  reviews: (status) => sb().from('reviews').select('id,overall,comment,author_name,verified,status,created_at,artisan:artisans(full_name,slug)')
    .eq('status', status).order('created_at', { ascending: false }).limit(100).then(ok),
  setReview: (id, status) => sb().from('reviews').update({ status }).eq('id', id).then(ok),
  reports: (status) => sb().from('reports').select('*').eq('status', status).order('created_at', { ascending: false }).limit(100).then(ok),
  setReport: async (id, status) => { const s = await auth.session(); return sb().from('reports').update({ status, resolved_by: s.user.id }).eq('id', id).then(ok); },
  photos: (status = 'pending') => sb().from('artisan_photos').select('*, artisan:artisans(full_name,slug)').eq('status', status).order('created_at').limit(60).then(ok),
  setPhoto: (id, status) => sb().from('artisan_photos').update({ status }).eq('id', id).then(ok),
  links: (status = 'unverified') => sb().from('social_links').select('*, artisan:artisans(full_name,slug)').eq('status', status).order('created_at').limit(100).then(ok),
  setLink: (id, status) => sb().from('social_links').update({ status }).eq('id', id).then(ok),
  // generic CRUD for reference tables (categories, specialties, neighborhoods)
  saveNeighborhood: (n) => rpc('admin_upsert_neighborhood', { p_id: n.id || null, p_slug: n.slug, p_name_ar: n.name_ar, p_name_fr: n.name_fr,
    p_lat: n.lat, p_lng: n.lng, p_radius_m: n.radius_m || 1500, p_is_active: n.is_active !== false }).finally(invalidateRef),
  save: (table, row) => (row.id ? sb().from(table).update(row).eq('id', row.id) : sb().from(table).insert(row)).then(ok).finally(invalidateRef),
  remove: (table, id) => sb().from(table).delete().eq('id', id).then(ok).finally(invalidateRef),
  reorder: (table, items) => Promise.all(items.map((it, i) => sb().from(table).update({ sort_order: (i + 1) * 10 }).eq('id', it.id).then(ok))).finally(invalidateRef),
  settings: () => sb().from('settings').select('key,value').then(ok),
  saveSetting: (key, value) => sb().from('settings').upsert({ key, value, updated_at: new Date().toISOString() }).then(ok).finally(invalidateRef),
};
