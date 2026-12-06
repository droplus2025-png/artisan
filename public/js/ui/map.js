// Leaflet + OpenStreetMap, loaded lazily (only on pages that show a map).
import { h } from '../core/dom.js';
import { t } from '../core/i18n.js';

const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet';
let loading = null;
export const MEKNES = [33.8935, -5.5547];

export function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  loading ??= new Promise((resolve, reject) => {
    const css = h('link', { rel: 'stylesheet', href: LEAFLET + '.css' });
    const js = h('script', { src: LEAFLET + '.js', async: true });
    js.onload = () => resolve(window.L);
    js.onerror = () => { loading = null; reject(new Error('map_unavailable')); };
    document.head.append(css, js);
  });
  return loading;
}

const OSM = { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attr: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>' };

function base(L, el, center, zoom) {
  const map = L.map(el, { scrollWheelZoom: false, zoomControl: true, attributionControl: true }).setView(center, zoom);
  L.tileLayer(OSM.url, { maxZoom: 19, attribution: OSM.attr }).addTo(map);
  return map;
}

/** Map with artisan markers (+ optional visitor marker). Returns {el, update(markers), destroy()}. */
export function resultsMap({ markers = [], origin = null, onOpen }) {
  const el = h('div', { class: 'map', role: 'region', 'aria-label': t('map.label') });
  let map, layer, L;
  const draw = (items) => {
    if (!map) return;
    layer.clearLayers();
    const pts = [];
    for (const m of items) {
      if (m.lat == null) continue;
      const mk = L.marker([m.lat, m.lng], { title: m.title }).addTo(layer);
      const pop = h('div', { class: 'popup' }, h('b', null, m.title), h('div', { class: 'muted' }, m.sub || ''),
        h('a', { href: m.href, 'data-link': '', onClick: () => onOpen?.() }, t('action.profile')));
      mk.bindPopup(pop);
      pts.push([m.lat, m.lng]);
    }
    if (origin) { L.circleMarker([origin.lat, origin.lng], { radius: 8, color: '#0f6b63', fillColor: '#0f6b63', fillOpacity: .9 }).addTo(layer).bindTooltip(t('map.you')); pts.push([origin.lat, origin.lng]); }
    if (pts.length > 1) map.fitBounds(pts, { padding: [30, 30], maxZoom: 15 }); else if (pts.length) map.setView(pts[0], 14);
  };
  loadLeaflet().then((l) => {
    L = l; map = base(L, el, origin ? [origin.lat, origin.lng] : MEKNES, 12); layer = L.layerGroup().addTo(map);
    draw(markers); setTimeout(() => map.invalidateSize(), 50);
  }).catch(() => el.replaceChildren(h('p', { class: 'muted pad' }, t('map.unavailable'))));
  return { el, update: (m) => draw(m), destroy: () => map?.remove() };
}

/** Single-pin map. `picker:true` lets the user click/drag to choose a point. */
export function pointMap({ lat, lng, picker = false, onPick, radius }) {
  const el = h('div', { class: 'map map-sm', role: 'region', 'aria-label': t('map.label') });
  let map, marker, circle, L;
  const show = (la, ln) => {
    if (!marker) {
      marker = L.marker([la, ln], { draggable: picker }).addTo(map);
      if (picker) marker.on('dragend', () => { const p = marker.getLatLng(); onPick?.(p.lat, p.lng); });
    } else marker.setLatLng([la, ln]);
  };
  loadLeaflet().then((l) => {
    L = l; const c = lat != null ? [lat, lng] : MEKNES;
    map = base(L, el, c, lat != null ? 15 : 12);
    if (lat != null) show(lat, lng);
    if (radius && lat != null) circle = L.circle(c, { radius, color: '#0f6b63', weight: 1, fillOpacity: .08 }).addTo(map);
    if (picker) map.on('click', (e) => { show(e.latlng.lat, e.latlng.lng); onPick?.(e.latlng.lat, e.latlng.lng); });
    setTimeout(() => map.invalidateSize(), 50);
  }).catch(() => el.replaceChildren(h('p', { class: 'muted pad' }, t('map.unavailable'))));
  return { el, set(la, ln) { if (!map) return; show(la, ln); map.setView([la, ln], Math.max(map.getZoom(), 15)); }, destroy: () => map?.remove() };
}
