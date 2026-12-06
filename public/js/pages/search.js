// Results page. All filters live in the query string, so a language switch or reload keeps them.
// The visitor's coordinates are NOT in the URL (privacy) — they come from local storage.
import { h, clear } from '../core/dom.js';
import { t, loc, fmtNumber } from '../core/i18n.js';
import { query, setQuery } from '../core/router.js';
import { location_, history } from '../core/store.js';
import * as api from '../services/api.js';
import { artisanCard, select, field, skeletonCards, empty, errorState, icon } from '../ui/components.js';
import { locationControl } from '../ui/locationControl.js';
import { resultsMap } from '../ui/map.js';

const PAGE = 20;

export default async function search({ query: q0 }) {
  const ref = await api.loadRef();
  const favIds = (await api.favIds().catch(() => null)) || (await import('../core/store.js')).guestFavs.list();
  const state = {
    cat: q0.cat || '', spec: q0.spec || '', nb: q0.nb || '', r: q0.r || '', rating: q0.rating || '', type: q0.type || '',
    sort: q0.sort || (location_.get() ? 'relevance' : 'recent'), view: q0.view || 'list',
  };
  let rows = [], total = 0, mapCtl = null, seq = 0;

  const catObj = () => ref.categories.find((c) => c.slug === state.cat);
  const specObj = () => ref.specialties.find((s) => s.slug === state.spec && s.category_id === catObj()?.id);
  const nbObj = () => ref.neighborhoods.find((n) => n.slug === state.nb);

  // ----- controls
  const cat = select([{ value: '', label: t('search.all_categories') }, ...ref.categories.map((c) => ({ value: c.slug, label: loc(c, 'name') }))], state.cat);
  const spec = select([], '');
  const fillSpec = () => {
    const c = catObj(); const list = c ? ref.specialties.filter((s) => s.category_id === c.id) : [];
    spec.replaceChildren(...[{ value: '', label: t('search.all_specialties') }, ...list.map((s) => ({ value: s.slug, label: loc(s, 'name') }))]
      .map((o) => h('option', { value: o.value, selected: o.value === state.spec }, o.label)));
    spec.disabled = !list.length;
  };
  const nb = select([{ value: '', label: t('filter.any_neighborhood') }, ...ref.neighborhoods.map((n) => ({ value: n.slug, label: loc(n, 'name') }))], state.nb);
  const radius = select([['', t('filter.default_radius')], ['2', '2 km'], ['5', '5 km'], ['10', '10 km'], ['20', '20 km'], ['50', '50 km']].map(([value, label]) => ({ value, label })), state.r);
  const rating = select([['', t('filter.any_rating')], ['3', '3★+'], ['4', '4★+'], ['4.5', '4.5★+']].map(([value, label]) => ({ value, label })), state.rating);
  const type = select([['', t('filter.any_service')], ['fixed', t('service.fixed')], ['mobile', t('service.mobile')]].map(([value, label]) => ({ value, label })), state.type);
  const sort = select([['relevance', t('sort.relevance')], ['nearest', t('sort.nearest')], ['rated', t('sort.rated')], ['reviewed', t('sort.reviewed')], ['recent', t('sort.recent')]]
    .map(([value, label]) => ({ value, label })), state.sort);
  fillSpec();

  const list = h('div', { class: 'stack', id: 'results' });
  const meta = h('p', { class: 'muted', role: 'status', 'aria-live': 'polite' });
  const more = h('button', { class: 'btn btn-ghost btn-block', type: 'button', hidden: true }, t('common.load_more'));
  const mapBox = h('div', { class: 'map-wrap', hidden: state.view !== 'map' });
  const locCtl = locationControl(ref, () => run(true));

  const panel = h('form', { class: 'card filters', onSubmit: (e) => e.preventDefault() },
    h('div', { class: 'filters-grid' },
      field(t('search.category'), cat), field(t('search.specialty'), spec), field(t('filter.neighborhood'), nb),
      field(t('filter.distance'), radius), field(t('filter.rating'), rating), field(t('filter.service'), type), field(t('sort.label'), sort)),
    locCtl);

  const sync = () => setQuery({ cat: state.cat, spec: state.spec, nb: state.nb, r: state.r, rating: state.rating, type: state.type,
    sort: state.sort === 'relevance' ? '' : state.sort, view: state.view === 'list' ? '' : state.view });

  const onFilter = () => {
    Object.assign(state, { cat: cat.value, nb: nb.value, r: radius.value, rating: rating.value, type: type.value, sort: sort.value });
    state.spec = spec.value;
    run(true);
  };
  cat.addEventListener('change', () => { state.cat = cat.value; state.spec = ''; fillSpec(); onFilter(); });
  [spec, nb, radius, rating, type, sort].forEach((el) => el.addEventListener('change', onFilter));

  const toggle = h('div', { class: 'seg', role: 'group', 'aria-label': t('search.view') },
    ['list', 'map'].map((v) => h('button', { type: 'button', class: state.view === v ? 'on' : '', 'aria-pressed': String(state.view === v),
      onClick: () => { state.view = v; sync(); applyView(); toggle.querySelectorAll('button').forEach((b, i) => { const on = ['list', 'map'][i] === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); } },
      icon(v === 'list' ? 'list' : 'map', 18), t('search.view_' + v))));

  function markers() {
    return rows.map((a) => ({ lat: a.lat, lng: a.lng, title: a.full_name, href: `/artisan/${a.slug}`,
      sub: (a.specialties?.[0] ? loc(a.specialties[0], 'name') : loc({ name_ar: a.category_name_ar, name_fr: a.category_name_fr }, 'name')) }));
  }
  function applyView() {
    const isMap = state.view === 'map';
    mapBox.hidden = !isMap;
    if (isMap && !mapCtl) { const o = location_.get(); mapCtl = resultsMap({ markers: markers(), origin: o }); mapBox.replaceChildren(mapCtl.el); }
    else if (isMap) mapCtl.update(markers());
  }

  async function run(reset) {
    const my = ++seq;
    if (reset) { rows = []; clear(list); list.append(skeletonCards(3)); more.hidden = true; sync(); }
    const o = location_.get();
    const nbRow = nbObj();
    try {
      const out = await api.searchArtisans({
        lat: o?.lat, lng: o?.lng, radius: state.r ? Number(state.r) * 1000 : null,
        category: catObj()?.id, specialty: specObj()?.id, neighborhood: nbRow?.id,
        minRating: state.rating ? Number(state.rating) : 0, serviceType: state.type || null,
        sort: !o && (state.sort === 'nearest' || state.sort === 'relevance') ? 'recent' : state.sort,
        limit: PAGE, offset: rows.length,
      });
      if (my !== seq) return;
      if (reset) clear(list);
      rows = rows.concat(out);
      total = out[0]?.total_count ?? rows.length;
      out.forEach((a) => list.append(artisanCard(a, { favs: favIds })));
      if (!rows.length) list.append(empty(t('search.empty_title'), t('search.empty_body'), h('button', { class: 'btn btn-ghost', onClick: () => { if (state.r !== '50') { radius.value = '50'; onFilter(); } } }, t('search.widen'))));
      meta.textContent = rows.length ? t('search.count', { n: fmtNumber(total) }) + (o ? '' : ' · ' + t('search.no_location')) : '';
      more.hidden = rows.length >= total;
      if (reset && rows.length && !state.__logged) { state.__logged = true; history.add({ cat: state.cat, spec: state.spec }); }
      if (state.view === 'map') applyView();
    } catch (e) { if (my === seq) { clear(list); list.append(errorState(e, () => run(true))); } }
  }
  more.addEventListener('click', () => run(false));

  const page = h('div', { class: 'container pad' }, h('h1', null, t('search.title')), panel,
    h('div', { class: 'row between wrap' }, meta, toggle), mapBox, list, more);
  applyView(); run(true);
  return { node: page, cleanup: () => mapCtl?.destroy() };
}
