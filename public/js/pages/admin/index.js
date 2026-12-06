// Admin dashboard shell. Authorization is enforced by RLS/RPC on the server; the checks here only shape the UI.
import { h } from '../../core/dom.js';
import { t, loc, fmtNumber } from '../../core/i18n.js';
import { navigate } from '../../core/router.js';
import * as api from '../../services/api.js';
import { skeletonCards, errorState, empty } from '../../ui/components.js';

const SECTIONS = [
  ['overview', false], ['artisans', false], ['photos', false], ['links', false], ['reviews', false], ['reports', false],
  ['categories', true], ['neighborhoods', true], ['settings', true],
];

export default async function admin({ params }) {
  const session = await api.auth.session();
  if (!session) { navigate('/login?next=/admin', { replace: true }); return h('div'); }
  const role = await api.auth.role();
  if (!role) return h('div', { class: 'container pad' }, empty(t('admin.forbidden'), t('admin.forbidden_body')));
  const isSuper = role === 'super';
  const section = params.section || 'overview';
  if (!SECTIONS.some(([k, su]) => k === section && (!su || isSuper))) { navigate('/admin', { replace: true }); return h('div'); }

  const body = h('div', { class: 'admin-body' }, skeletonCards(2));
  const nav = h('nav', { class: 'admin-nav', 'aria-label': t('admin.title') }, SECTIONS.filter(([, su]) => !su || isSuper).map(([k]) =>
    h('a', { href: '/admin/' + k, 'data-link': '', class: k === section ? 'on' : '', 'aria-current': k === section ? 'page' : undefined }, t('admin.' + k))));

  const load = {
    overview: () => overview(),
    artisans: () => import('./artisans.js').then((m) => m.default({ isSuper })),
    photos: () => import('./moderation.js').then((m) => m.photos()),
    links: () => import('./moderation.js').then((m) => m.links()),
    reviews: () => import('./moderation.js').then((m) => m.reviews()),
    reports: () => import('./moderation.js').then((m) => m.reports()),
    categories: () => import('./catalog.js').then((m) => m.categories()),
    neighborhoods: () => import('./catalog.js').then((m) => m.neighborhoods()),
    settings: () => import('./catalog.js').then((m) => m.settings()),
  }[section];
  load().then((node) => body.replaceChildren(node)).catch((e) => body.replaceChildren(errorState(e, () => navigate(location.pathname + location.search))));

  return h('div', { class: 'container pad' }, h('h1', null, t('admin.title'), h('span', { class: 'badge' }, role)), nav, body);
}

async function overview() {
  const s = await api.admin.stats();
  const n = (o, k) => fmtNumber(o?.[k] || 0);
  const tile = (label, value, href) => h(href ? 'a' : 'div', { class: 'stat card', href, 'data-link': href ? '' : undefined }, h('b', null, value), h('span', { class: 'muted' }, label));
  return h('div', { class: 'stack' },
    h('div', { class: 'stat-grid' },
      tile(t('admin.pending_artisans'), n(s.artisans, 'pending'), '/admin/artisans'), tile(t('admin.approved_artisans'), n(s.artisans, 'approved')),
      tile(t('admin.photos_pending'), fmtNumber(s.photos_pending), '/admin/photos'), tile(t('admin.links_unverified'), fmtNumber(s.links_unverified), '/admin/links'),
      tile(t('admin.reviews_pending'), n(s.reviews, 'pending'), '/admin/reviews'), tile(t('admin.reports_open'), fmtNumber(s.reports_open), '/admin/reports')),
    h('section', { class: 'card' }, h('h2', null, t('admin.contacts_30d')),
      h('div', { class: 'stat-grid' }, ['profile_view', 'call', 'whatsapp', 'directions', 'social'].map((k) => tile(t('acct.ev_' + k), n(s.contacts_30d, k))))),
    h('section', { class: 'card' }, h('h2', null, t('admin.top_categories')),
      s.top_categories?.length ? h('ol', null, s.top_categories.map((c) => h('li', null, loc(c, 'name'), ' — ', fmtNumber(c.n)))) : h('p', { class: 'muted' }, t('common.none'))));
}
