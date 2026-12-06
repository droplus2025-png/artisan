// App shell: header (logo, nav, language switcher, account) + footer.
import { h } from '../core/dom.js';
import { t, getLang, setLang, LANGS } from '../core/i18n.js';
import { rerender } from '../core/router.js';
import { icon } from './components.js';
import * as api from '../services/api.js';
import { isConfigured } from '../services/supabase.js';

let nav, langBox, footer;
export const authState = { session: null, role: null };

export function buildShell(root) {
  nav = h('nav', { class: 'nav', 'aria-label': t('nav.main') });
  langBox = h('div', { class: 'lang', role: 'group', 'aria-label': t('nav.language') });
  const header = h('header', { class: 'site-header' },
    h('div', { class: 'container bar' },
      h('a', { href: '/', 'data-link': '', class: 'brand', 'aria-label': t('app.name') },
        h('span', { class: 'logo' }, icon('pin', 22)), h('span', { class: 'brand-text' }, t('app.name'))),
      nav, langBox));
  footer = h('footer', { class: 'site-footer' });
  const main = h('main', { id: 'main', tabindex: '-1' });
  root.replaceChildren(header, main, footer);
  paint();
  return main;
}

export function paint() {
  document.title = t('app.title');
  document.getElementById('skip').textContent = t('nav.skip');
  document.querySelector('.brand-text').textContent = t('app.name');
  nav.setAttribute('aria-label', t('nav.main'));
  nav.replaceChildren(
    navLink('/search', 'search', t('nav.search')),
    navLink('/favorites', 'heart', t('nav.favorites')),
    authState.session
      ? navLink(authState.role ? '/admin' : '/account', 'user', authState.role ? t('nav.admin') : t('nav.account'))
      : navLink('/login', 'user', t('nav.login')),
  );
  langBox.replaceChildren(...Object.entries(LANGS).map(([code, l]) =>
    h('button', { type: 'button', lang: code, class: code === getLang() ? 'on' : '', 'aria-pressed': String(code === getLang()),
      onClick: async () => { if (code !== getLang()) { await setLang(code); paint(); rerender(); } } }, code === 'ar' ? 'ع' : 'FR')));
  langBox.setAttribute('aria-label', t('nav.language'));
  footer.replaceChildren(h('div', { class: 'container foot' },
    h('span', null, t('footer.tagline')),
    h('a', { href: '/register', 'data-link': '' }, t('nav.join')),
    h('span', { class: 'muted' }, '© OpenStreetMap contributors')));
}

const navLink = (href, ic, label) => h('a', { href, 'data-link': '', class: 'nav-link', 'aria-label': label }, icon(ic, 20), h('span', { class: 'nav-label' }, label));

export async function refreshAuth() {
  if (!isConfigured()) return;
  try {
    authState.session = await api.auth.session();
    authState.role = authState.session ? await api.auth.role() : null;
  } catch { authState.session = null; authState.role = null; }
  paint();
}
