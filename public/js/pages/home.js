import { h } from '../core/dom.js';
import { t, loc } from '../core/i18n.js';
import { navigate } from '../core/router.js';
import { location_, recent, history } from '../core/store.js';
import * as api from '../services/api.js';
import { artisanCard, categoryIcon, select, skeletonCards, icon, field } from '../ui/components.js';
import { locationControl } from '../ui/locationControl.js';

export default async function home() {
  const ref = await api.loadRef();
  const page = h('div', null);

  // ---------- search form
  const cat = select([{ value: '', label: t('search.all_categories') }, ...ref.categories.map((c) => ({ value: c.slug, label: loc(c, 'name') }))], '');
  const spec = select([{ value: '', label: t('search.all_specialties') }], '', { disabled: true });
  cat.addEventListener('change', () => {
    const c = ref.categories.find((x) => x.slug === cat.value);
    const list = c ? ref.specialties.filter((s) => s.category_id === c.id) : [];
    spec.replaceChildren(...[{ value: '', label: t('search.all_specialties') }, ...list.map((s) => ({ value: s.slug, label: loc(s, 'name') }))]
      .map((o) => h('option', { value: o.value }, o.label)));
    spec.disabled = !list.length;
  });
  const go = (e) => {
    e?.preventDefault();
    const q = { cat: cat.value, spec: spec.value };
    history.add(q);
    navigate('/search?' + new URLSearchParams(Object.entries(q).filter(([, v]) => v)));
  };
  const hero = h('section', { class: 'hero' }, h('div', { class: 'container' },
    h('h1', null, t('home.title')), h('p', { class: 'lead' }, t('home.subtitle')),
    h('form', { class: 'card search-box', onSubmit: go },
      field(t('search.category'), cat), field(t('search.specialty'), spec),
      locationControl(ref, () => {}),
      h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, icon('search', 18), t('search.submit')))));

  // ---------- categories
  const cats = h('section', { class: 'container section' }, h('h2', null, t('home.categories')),
    h('div', { class: 'cat-grid' }, ref.categories.map((c) =>
      h('a', { class: 'cat-tile', href: `/search?cat=${c.slug}`, 'data-link': '' }, categoryIcon(c), h('span', null, loc(c, 'name'))))));

  // ---------- history / recent (local only)
  const extras = h('section', { class: 'container section' });
  const hist = history.list(), rec = recent.list();
  if (hist.length) extras.append(h('h3', null, t('home.recent_searches')), h('div', { class: 'chips' }, hist.map((x) => {
    const c = ref.categories.find((k) => k.slug === x.q.cat);
    return h('a', { class: 'chip', href: '/search?' + new URLSearchParams(Object.entries(x.q).filter(([, v]) => v)), 'data-link': '' }, c ? loc(c, 'name') : t('search.all_categories'));
  })));
  if (rec.length) extras.append(h('h3', null, t('home.recently_viewed')), h('div', { class: 'chips' }, rec.map((x) =>
    h('a', { class: 'chip', href: `/artisan/${x.slug}`, 'data-link': '' }, x.name))));

  // ---------- dynamic lists (ranked by proximity when a location is known)
  const origin = location_.get();
  const base = origin ? { lat: origin.lat, lng: origin.lng } : {};
  const sections = [
    ['home.featured', { ...base, limit: 20 }, (r) => r.filter((a) => a.is_featured).slice(0, 4)],
    ['home.top_rated', { ...base, sort: 'rated', limit: 12 }, (r) => r.filter((a) => a.rating_count > 0).slice(0, 4)],
    ['home.recent', { ...base, sort: 'recent', limit: 4 }, (r) => r],
  ].map(([title, params, pick]) => {
    const box = h('section', { class: 'container section' }, h('h2', null, t(title)), skeletonCards(1));
    api.searchArtisans({ ...params, radius: 50000 }).then((rows) => {
      const items = pick(rows);
      if (!items.length) { box.remove(); return; }
      box.replaceChildren(h('h2', null, t(title)), h('div', { class: 'grid' }, items.map((a) => artisanCard(a))));
    }).catch(() => box.remove());
    return box;
  });

  const cta = h('section', { class: 'container section' }, h('div', { class: 'cta card' },
    h('div', null, h('h2', null, t('home.cta_title')), h('p', null, t('home.cta_body'))),
    h('a', { class: 'btn btn-accent', href: '/register', 'data-link': '' }, t('nav.join'))));

  page.append(hero, cats, extras, ...sections, cta);
  return page;
}
