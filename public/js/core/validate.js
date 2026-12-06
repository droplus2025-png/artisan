// Frontend validation (mirrors the database rules; the DB remains the source of truth).

/** Normalize a Moroccan mobile number to +212XXXXXXXXX or null. Mirrors SQL normalize_phone(). */
export function normalizePhone(input) {
  if (input == null) return null;
  let d = String(input).replace(/[^0-9]/g, '');
  if (d.startsWith('00212')) d = d.slice(5);
  else if (d.startsWith('212')) d = d.slice(3);
  else if (d.startsWith('0')) d = d.slice(1);
  return /^[567][0-9]{8}$/.test(d) ? '+212' + d : null;
}

const HOSTS = {
  facebook: /^([a-z0-9-]+\.)*(facebook\.com|fb\.com|fb\.me)$/i,
  instagram: /^([a-z0-9-]+\.)*instagram\.com$/i,
  tiktok: /^([a-z0-9-]+\.)*tiktok\.com$/i,
  youtube: /^([a-z0-9-]+\.)*(youtube\.com|youtu\.be)$/i,
  website: /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9-]+)+$/i,
};
export const PLATFORMS = Object.keys(HOSTS);

/** https only, host must match the platform, no whitespace/quotes. Mirrors SQL _valid_social_url(). */
export function validSocialUrl(platform, url) {
  if (!HOSTS[platform] || typeof url !== 'string' || url.length > 300 || /[\s<>"']/.test(url)) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && HOSTS[platform].test(u.hostname);
  } catch { return false; }
}

export function guessPlatform(url) {
  try {
    const host = new URL(url).hostname;
    return PLATFORMS.find((p) => p !== 'website' && HOSTS[p].test(host)) || 'website';
  } catch { return 'website'; }
}

/** Magic-byte sniffing: never trust file.type alone. */
export async function sniffImage(file) {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  if (hex.startsWith('ffd8ff')) return 'image/jpeg';
  if (hex.startsWith('89504e470d0a1a0a')) return 'image/png';
  if (hex.startsWith('52494646') && hex.slice(16, 24) === '57454250') return 'image/webp';
  return null;
}

/** Haversine distance in metres (used for nearest-neighbourhood lookup; real search is done by PostGIS). */
export function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371008.8, r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lng2 - lng1) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
