// Visitor geolocation. Permission is requested ONLY when the visitor presses a location button.
// Coordinates are rounded (~100 m), kept in this browser only, and never put in URLs.
import { location_ } from '../core/store.js';
import { haversine } from '../core/validate.js';

export const roundCoord = (n) => Math.round(n * 1000) / 1000;

/** Resolves {lat,lng}; rejects with Error.key = err.geo_denied | err.geo_unavailable | err.geo_timeout | err.geo_unsupported */
export function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(Object.assign(new Error('unsupported'), { key: 'err.geo_unsupported' }));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: roundCoord(p.coords.latitude), lng: roundCoord(p.coords.longitude) }),
      (e) => reject(Object.assign(new Error(e.message), {
        key: e.code === 1 ? 'err.geo_denied' : e.code === 3 ? 'err.geo_timeout' : 'err.geo_unavailable',
      })),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
  });
}

export async function useMyLocation() {
  const p = await getPosition();
  const loc = { lat: p.lat, lng: p.lng, source: 'gps' };
  location_.set(loc);
  return loc;
}

export function useNeighborhood(nb) {
  const loc = { lat: nb.lat, lng: nb.lng, source: 'manual', nb: nb.slug };
  location_.set(loc);
  return loc;
}

/** Search radius to use for a visitor: neighborhoods advertise their own typical radius. */
export function nearestNeighborhood(neighborhoods, lat, lng) {
  let best = null, bd = Infinity;
  for (const n of neighborhoods) {
    if (n.lat == null) continue;
    const d = haversine(lat, lng, n.lat, n.lng);
    if (d < bd) { bd = d; best = n; }
  }
  return best && bd <= 8000 ? best : null;
}
