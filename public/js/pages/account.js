// Artisan dashboard: status, stats, service-request confirmation, profile edit, photos, links.
import { h } from '../core/dom.js';
import { t, fmtDate, fmtNumber } from '../core/i18n.js';
import { navigate } from '../core/router.js';
import * as api from '../services/api.js';
import { field, busy, toast, icon, badge, confirmDialog, empty, avatar } from '../ui/components.js';
import { normalizePhone, validSocialUrl, guessPlatform } from '../core/validate.js';
import { prepareImage, uploadImage } from '../services/media.js';
import { mediaUrl } from '../services/supabase.js';
import { refreshAuth } from '../ui/layout.js';

export default async function account() {
  const session = await api.auth.session();
  if (!session) { navigate('/login?next=/account', { replace: true }); return h('div'); }
  const a = await api.myArtisan();
  const signOut = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onClick: async () => { await api.auth.signOut(); await refreshAuth(); navigate('/', { replace: true }); } }, icon('logout', 16), t('auth.logout'));
  if (!a) {
    return h('div', { class: 'container pad narrow' }, h('div', { class: 'row between' }, h('h1', null, t('acct.title')), signOut),
      empty(t('acct.no_profile'), t('acct.no_profile_body'), h('a', { class: 'btn btn-primary', href: '/register', 'data-link': '' }, t('nav.join'))));
  }
  const [stats, requests, photos, links] = await Promise.all([api.myStats().catch(() => null), api.myRequests().catch(() => []), api.myPhotos(a.id), api.myLinks(a.id)]);

  // ---- status banner
  const statusBox = h('div', { class: 'card banner ' + a.status },
    h('div', { class: 'row between wrap' }, h('b', null, t('status.' + a.status)), a.status === 'approved' && h('a', { class: 'btn btn-ghost btn-sm', href: `/artisan/${a.slug}`, 'data-link': '' }, t('acct.view_public'))),
    h('p', null, t('acct.status_' + a.status)), a.status_reason && h('p', { class: 'muted' }, a.status_reason),
    a.needs_review && h('p', { class: 'muted' }, t('acct.needs_review')));

  // ---- stats
  const ev = stats?.events_30d || {};
  const comp = stats?.completeness ?? 0;
  const statsBox = h('section', { class: 'card' }, h('h2', null, t('acct.stats')),
    h('div', { class: 'stat-grid' }, ['profile_view', 'call', 'whatsapp', 'directions'].map((k) => h('div', { class: 'stat' }, h('b', null, fmtNumber(ev[k] || 0)), h('span', { class: 'muted' }, t('acct.ev_' + k))))),
    h('p', { class: 'muted' }, t('acct.stats_note')),
    h('div', { class: 'meter', role: 'progressbar', 'aria-valuenow': comp, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': t('acct.completeness') }, h('i', { style: `width:${comp}%` })),
    h('p', null, t('acct.completeness'), ': ', h('b', null, comp + '%')), comp < 100 && h('p', { class: 'muted' }, t('acct.completeness_tip')));

  // ---- confirm a job (gives the customer a verified-review right)
  const codeIn = h('input', { class: 'input', inputmode: 'numeric', maxlength: 8, autocomplete: 'off', dir: 'ltr' });
  const confirmBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, t('acct.confirm'));
  const reqList = h('ul', { class: 'plain' }, requests.map((r) => h('li', { class: 'row between' }, h('span', null, fmtDate(r.created_at)),
    badge(t('req.' + r.status) + (r.reviewed ? ' · ' + t('req.reviewed') : ''), r.status === 'completed' ? 'badge-ok' : ''))));
  const reqBox = h('section', { class: 'card stack' }, h('h2', null, t('acct.requests')), h('p', { class: 'muted' }, t('acct.requests_hint')),
    a.status === 'approved' && h('form', { class: 'row gap-sm', onSubmit: busy(confirmBtn, async (e) => {
      e.preventDefault();
      try { await api.confirmRequest(codeIn.value.trim()); toast(t('acct.confirmed')); codeIn.value = ''; navigate('/account', { replace: true }); }
      catch (ex) { toast(t(ex.key || 'err.generic'), 'error'); }
    }) }, field(t('acct.code'), codeIn), confirmBtn),
    requests.length ? reqList : h('p', { class: 'muted' }, t('acct.no_requests')));

  // ---- edit
  const f = {
    full_name: h('input', { class: 'input', value: a.full_name, maxlength: 80 }),
    phone: h('input', { class: 'input', value: a.phone, type: 'tel', dir: 'ltr' }),
    whatsapp: h('input', { class: 'input', value: a.whatsapp || '', type: 'tel', dir: 'ltr' }),
    bio: h('textarea', { class: 'textarea', rows: 5, maxlength: 1000, dir: 'auto' }),
  };
  f.bio.value = a.bio || '';
  const save = h('button', { class: 'btn btn-primary', type: 'submit' }, t('common.save'));
  const edit = h('form', { class: 'card stack', onSubmit: busy(save, async (e) => {
    e.preventDefault();
    const phone = normalizePhone(f.phone.value), wa = f.whatsapp.value.trim() ? normalizePhone(f.whatsapp.value) : null;
    if (!phone) return toast(t('err.invalid_phone'), 'error');
    if (f.whatsapp.value.trim() && !wa) return toast(t('err.invalid_whatsapp'), 'error');
    try { await api.updateArtisan(a.id, { full_name: f.full_name.value.trim(), phone, whatsapp: wa, bio: f.bio.value.trim() || null }); toast(t('common.saved')); }
    catch (ex) { toast(t(ex.key || 'err.generic'), 'error'); }
  }) }, h('h2', null, t('acct.edit')), field(t('reg.name'), f.full_name), field(t('reg.phone'), f.phone), field(t('reg.whatsapp'), f.whatsapp),
    field(t('reg.bio'), f.bio, { hint: t('acct.edit_hint') }), save);

  // ---- photos
  const grid = h('div', { class: 'gallery' });
  const input = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: true, class: 'sr-only', id: 'newph' });
  const drawPhotos = (list) => grid.replaceChildren(...list.map((p) => h('div', { class: 'thumb' },
    h('img', { src: mediaUrl(p.thumb_path), alt: '', loading: 'lazy' }), badge(t('media.' + p.status), p.status === 'approved' ? 'badge-ok' : p.status === 'rejected' ? 'badge-warn' : ''),
    h('button', { class: 'mini', type: 'button', onClick: async () => { await api.updateArtisan(a.id, { avatar_path: p.thumb_path }); toast(t('common.saved')); } }, t('reg.avatar_set')),
    h('button', { class: 'icon-btn x', type: 'button', 'aria-label': t('common.delete'), onClick: async () => {
      if (!(await confirmDialog(t('common.confirm_delete')))) return;
      await api.deletePhoto(p); drawPhotos(list = list.filter((x) => x.id !== p.id));
    } }, icon('x', 14)))));
  let cur = photos; drawPhotos(cur);
  input.addEventListener('change', async () => {
    for (const file of [...input.files]) {
      try { const up = await uploadImage(a.id, await prepareImage(file)); await api.addPhoto({ artisan_id: a.id, ...up }); toast(t('acct.photo_pending')); }
      catch (ex) { toast(t(ex.key || 'err.generic'), 'error'); }
    }
    input.value = ''; cur = await api.myPhotos(a.id); drawPhotos(cur);
  });
  const photoBox = h('section', { class: 'card stack' }, h('h2', null, t('acct.photos')), h('p', { class: 'muted' }, t('acct.photos_hint')),
    h('label', { class: 'btn btn-ghost', for: 'newph' }, icon('camera', 18), t('reg.add_photos')), input, grid);

  // ---- links
  const linkBox = h('section', { class: 'card stack' }, h('h2', null, t('reg.links')));
  const url = h('input', { class: 'input', type: 'url', dir: 'ltr', placeholder: 'https://instagram.com/…' });
  let myLinks = links;
  const drawLinks = () => linkList.replaceChildren(...myLinks.map((l) => h('div', { class: 'row between chip' }, h('span', { dir: 'ltr' }, l.url), badge(t('link.' + l.status), l.status === 'verified' ? 'badge-ok' : l.status === 'flagged' ? 'badge-warn' : ''),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.delete'), onClick: async () => { await api.deleteLink(l.id); myLinks = myLinks.filter((x) => x.id !== l.id); drawLinks(); } }, icon('x', 16)))));
  const linkList = h('div', { class: 'stack' });
  const add = h('button', { class: 'btn btn-ghost', type: 'button' }, icon('plus', 16), t('reg.add_link'));
  add.addEventListener('click', busy(add, async () => {
    const u = url.value.trim(); const platform = guessPlatform(u);
    if (!validSocialUrl(platform, u)) return toast(t('err.invalid_link'), 'error');
    try { await api.addLink({ artisan_id: a.id, platform, url: u }); myLinks = await api.myLinks(a.id); url.value = ''; drawLinks(); }
    catch (ex) { toast(t(ex.key || 'err.generic'), 'error'); }
  }));
  drawLinks(); linkBox.append(linkList, field('', url), add);

  return h('div', { class: 'container pad narrow stack' }, h('div', { class: 'row between' }, h('div', { class: 'row gap' }, avatar(a, 48), h('h1', null, a.full_name)), signOut),
    statusBox, statsBox, reqBox, edit, photoBox, linkBox);
}
