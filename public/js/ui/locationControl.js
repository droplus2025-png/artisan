// "Use my location" + manual neighborhood selection, with graceful handling of denied/unavailable GPS.
import { h } from '../core/dom.js';
import { t, loc } from '../core/i18n.js';
import { icon, select } from './components.js';
import { useMyLocation, useNeighborhood } from '../services/geo.js';
import { location_ } from '../core/store.js';

/** onChange(locOrNull) is called whenever the visitor's origin changes. */
export function locationControl(ref, onChange) {
  const status = h('p', { class: 'loc-status muted', role: 'status', 'aria-live': 'polite' });
  const current = () => location_.get();
  const nbs = ref.neighborhoods.filter((n) => n.lat != null);
  const sel = select([{ value: '', label: t('loc.choose_nb') }, ...nbs.map((n) => ({ value: n.slug, label: loc(n, 'name') }))], current()?.nb || '',
    { 'aria-label': t('loc.choose_nb') });

  const describe = () => {
    const c = current();
    status.className = 'loc-status muted';
    if (!c) status.textContent = t('loc.none');
    else if (c.source === 'gps') status.textContent = t('loc.using_gps');
    else status.textContent = t('loc.using_nb', { name: loc(nbs.find((n) => n.slug === c.nb), 'name') });
  };

  const gps = h('button', { type: 'button', class: 'btn btn-ghost loc-btn' }, icon('locate', 18), t('loc.use_gps'));
  gps.addEventListener('click', async () => {
    gps.disabled = true; status.textContent = t('loc.locating');
    try { const c = await useMyLocation(); sel.value = ''; describe(); onChange?.(c); }
    catch (e) { status.className = 'loc-status error-text'; status.textContent = t(e.key || 'err.geo_unavailable') + ' ' + t('loc.fallback'); sel.focus(); }
    finally { gps.disabled = false; }
  });
  sel.addEventListener('change', () => {
    const n = nbs.find((x) => x.slug === sel.value);
    if (n) { const c = useNeighborhood(n); describe(); onChange?.(c); }
    else { location_.clear(); describe(); onChange?.(null); }
  });
  describe();
  return h('div', { class: 'loc-control' }, h('div', { class: 'row wrap' }, gps, sel), status);
}
