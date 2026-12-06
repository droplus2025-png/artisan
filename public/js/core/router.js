// History-API router. Language switches re-render the current route without touching the URL,
// so search filters (kept in the query string) survive a language change.
const routes = [];
let outlet = null;
let cleanup = null;
let current = null;
let token = 0;

export function route(pattern, loader) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/\/:([a-z]+)/g, (_, k) => { keys.push(k); return '/([^/]+)'; }).replace(/\*$/, '.*') + '/?$');
  routes.push({ re, keys, loader, is404: pattern === '/404' });
}

export function startRouter(el, renderShell) {
  outlet = el;
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[data-link]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    navigate(a.getAttribute('href'));
  });
  window.addEventListener('popstate', () => render());
  return render(renderShell);
}

export function navigate(url, { replace = false } = {}) {
  if (replace) history.replaceState({}, '', url); else history.pushState({}, '', url);
  return render();
}

export const query = () => Object.fromEntries(new URLSearchParams(location.search));
export function setQuery(params, { replace = true } = {}) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== '' && v != null) sp.set(k, v);
  const url = location.pathname + (sp.size ? '?' + sp : '');
  if (replace) history.replaceState({}, '', url); else history.pushState({}, '', url);
}

export async function render() {
  const my = ++token;
  const path = location.pathname.replace(/\/+$/, '') || '/';
  let hit = null;
  for (const r of routes) {
    const m = r.re.exec(path);
    if (m) { hit = { r, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) }; break; }
  }
  if (typeof cleanup === 'function') { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
  current = hit;
  const loader = hit ? hit.r.loader : routes.find((r) => r.is404)?.loader;
  const mod = await loader();
  if (my !== token) return; // a newer navigation won
  const result = await mod.default({ params: hit?.params || {}, query: query(), path });
  if (my !== token) return;
  const node = result?.node ?? result;
  cleanup = result?.cleanup || null;
  outlet.replaceChildren(node);
  window.scrollTo(0, 0);
  const main = document.getElementById('main'); if (main && !outlet.contains(document.activeElement)) main.focus?.({ preventScroll: true });
}

export const rerender = () => render();
export const currentRoute = () => current;
