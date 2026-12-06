import { initI18n, t } from './core/i18n.js';
import { route, startRouter } from './core/router.js';
import { h } from './core/dom.js';
import { buildShell, refreshAuth } from './ui/layout.js';
import { initSupabase, isConfigured } from './services/supabase.js';
import * as api from './services/api.js';

route('/', () => import('./pages/home.js'));
route('/search', () => import('./pages/search.js'));
route('/artisan/:slug', () => import('./pages/profile.js'));
route('/register', () => import('./pages/register.js'));
route('/login', () => import('./pages/login.js'));
route('/account', () => import('./pages/account.js'));
route('/favorites', () => import('./pages/favorites.js'));
route('/admin', () => import('./pages/admin/index.js'));
route('/admin/:section', () => import('./pages/admin/index.js'));
route('/404', () => import('./pages/notfound.js'));

async function boot() {
  await initI18n();
  const main = buildShell(document.getElementById('app'));
  if (!isConfigured()) {
    main.replaceChildren(h('div', { class: 'container pad' }, h('div', { class: 'card pad' },
      h('h1', null, t('setup.title')), h('p', null, t('setup.body')), h('code', null, 'SUPABASE_URL · SUPABASE_ANON_KEY → node scripts/build.mjs'))));
    return;
  }
  try { await initSupabase(); } catch { main.replaceChildren(h('div', { class: 'container pad' }, h('p', null, t('err.network')))); return; }
  await refreshAuth();
  api.auth.onChange(() => refreshAuth());
  await startRouter(main);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
}
boot();
