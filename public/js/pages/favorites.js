import { h } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { guestFavs } from '../core/store.js';
import * as api from '../services/api.js';
import { artisanCard, empty } from '../ui/components.js';

export default async function favorites() {
  const signedIn = await api.favIds().catch(() => null);
  const ids = signedIn ?? guestFavs.list();
  const rows = await api.artisansByIds(ids);
  return h('div', { class: 'container pad' }, h('h1', null, t('fav.title')),
    signedIn === null && ids.length > 0 && h('p', { class: 'muted' }, t('fav.guest_hint'), ' ', h('a', { href: '/login', 'data-link': '' }, t('nav.login'))),
    rows.length ? h('div', { class: 'grid' }, rows.map((a) => artisanCard(a, { favs: ids })))
      : empty(t('fav.empty_title'), t('fav.empty_body'), h('a', { class: 'btn btn-primary', href: '/search', 'data-link': '' }, t('nav.search'))));
}
