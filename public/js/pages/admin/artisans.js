import { h } from '../../core/dom.js';
import { debounce } from '../../core/dom.js';
import { t, loc, fmtDate } from '../../core/i18n.js';
import * as api from '../../services/api.js';
import { badge, select, field, busy, toast, openSheet, icon, empty, skeletonCards, confirmDialog } from '../../ui/components.js';
import { normalizePhone } from '../../core/validate.js';

const STATUSES = ['pending', 'approved', 'rejected', 'suspended', 'archived'];

export default async function artisans({ isSuper }) {
  const ref = await api.loadRef();
  const st = { status: 'pending', q: '', page: 0 };
  const list = h('div', { class: 'stack' });
  const pager = h('div', { class: 'row between' });
  const statusSel = select([{ value: '', label: t('admin.all') }, ...STATUSES.map((s) => ({ value: s, label: t('status.' + s) }))], st.status);
  const q = h('input', { class: 'input', type: 'search', placeholder: t('admin.search_ph'), 'aria-label': t('admin.search_ph') });

  async function load() {
    list.replaceChildren(skeletonCards(2));
    try {
      const { rows, count } = await api.admin.artisans(st);
      list.replaceChildren(...(rows.length ? rows.map(row) : [empty(t('admin.nothing'))]));
      pager.replaceChildren(
        h('button', { class: 'btn btn-ghost btn-sm', disabled: st.page === 0, onClick: () => { st.page--; load(); } }, t('common.back')),
        h('span', { class: 'muted' }, `${st.page * 25 + (rows.length ? 1 : 0)}–${st.page * 25 + rows.length} / ${count ?? rows.length}`),
        h('button', { class: 'btn btn-ghost btn-sm', disabled: (st.page + 1) * 25 >= (count ?? 0), onClick: () => { st.page++; load(); } }, t('common.next')));
    } catch (e) { list.replaceChildren(h('p', { class: 'error-text' }, t(e.key || 'err.generic'))); }
  }

  async function setStatus(a, status) {
    let reason = '';
    if (status === 'rejected' || status === 'suspended') {
      reason = await askReason(t('admin.reason_for', { s: t('status.' + status) }));
      if (reason === null) return;
    }
    try { await api.admin.setStatus(a.id, status, reason); toast(t('common.saved')); load(); } catch (e) { toast(t(e.key || 'err.generic'), 'error'); }
  }

  function row(a) {
    const cat = a.cats?.find((c) => c.is_primary)?.category;
    const flag = (key, label) => h('label', { class: 'check sm' }, h('input', { type: 'checkbox', checked: !!a[key], disabled: !isSuper, onChange: async (e) => {
      try { await api.admin.setFlags(a.id, { [key]: e.target.checked }); toast(t('common.saved')); } catch (ex) { e.target.checked = !e.target.checked; toast(t(ex.key || 'err.generic'), 'error'); }
    } }), label);
    const act = (s, label, cls = 'btn-ghost') => h('button', { class: `btn btn-sm ${cls}`, type: 'button', disabled: !isSuper, onClick: () => setStatus(a, s) }, label);
    return h('article', { class: 'card admin-row' },
      h('div', { class: 'row between wrap' }, h('div', null, h('b', null, a.full_name), h('div', { class: 'muted', dir: 'ltr' }, a.phone),
        h('div', { class: 'muted' }, [cat && loc(cat, 'name'), a.neighborhood && loc(a.neighborhood, 'name'), fmtDate(a.created_at)].filter(Boolean).join(' · '))),
        h('div', { class: 'chips' }, badge(t('status.' + a.status), a.status === 'approved' ? 'badge-ok' : a.status === 'pending' ? '' : 'badge-warn'), a.needs_review && badge(t('admin.needs_review'), 'badge-warn'))),
      h('div', { class: 'row wrap gap-sm' }, flag('is_verified', t('badge.verified')), flag('is_featured', t('admin.featured')), flag('phone_verified', t('admin.phone_verified'))),
      h('div', { class: 'row wrap gap-sm' },
        a.status !== 'approved' && act('approved', t('admin.approve'), 'btn-primary'),
        a.status === 'pending' && act('rejected', t('admin.reject')),
        a.status === 'approved' && act('suspended', t('admin.suspend')),
        a.status === 'suspended' && act('approved', t('admin.reactivate'), 'btn-primary'),
        a.status !== 'archived' && act('archived', t('admin.archive')),
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onClick: () => editSheet(a) }, icon('edit', 16), t('common.edit')),
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onClick: () => dupSheet(a) }, t('admin.duplicates')),
        h('a', { class: 'btn btn-ghost btn-sm', href: `/artisan/${a.slug}`, 'data-link': '' }, t('action.profile'))));
  }

  function askReason(title) {
    return new Promise((res) => {
      const ta = h('textarea', { class: 'textarea', rows: 3, maxlength: 300 });
      let done = false; const fin = (v) => { if (!done) { done = true; res(v); s.close(); } };
      const s = openSheet(title, h('div', { class: 'stack' }, ta, h('div', { class: 'row end' },
        h('button', { class: 'btn btn-ghost', onClick: () => fin(null) }, t('common.cancel')), h('button', { class: 'btn btn-primary', onClick: () => fin(ta.value.trim()) }, t('common.confirm')))), { onClose: () => fin(null) });
    });
  }

  async function dupSheet(a) {
    const body = h('div', { class: 'stack' }, skeletonCards(1)); openSheet(t('admin.duplicates'), body);
    try {
      const rows = await api.admin.duplicates(a.id);
      body.replaceChildren(...(rows.length ? rows.map((d) => h('div', { class: 'card' }, h('b', null, d.full_name), ' ', h('span', { dir: 'ltr' }, d.phone), ' ', badge(t('status.' + d.status)),
        h('div', { class: 'muted' }, d.same_phone ? t('admin.same_phone') : t('admin.similar_name', { n: Math.round(d.similarity * 100) })))) : [h('p', null, t('admin.no_duplicates'))]));
    } catch (e) { body.replaceChildren(h('p', { class: 'error-text' }, t(e.key || 'err.generic'))); }
  }

  async function editSheet(a) {
    const full = await api.admin.artisan(a.id);
    const f = { full_name: h('input', { class: 'input', value: full.full_name }), phone: h('input', { class: 'input', value: full.phone, dir: 'ltr' }),
      whatsapp: h('input', { class: 'input', value: full.whatsapp || '', dir: 'ltr' }), bio: h('textarea', { class: 'textarea', rows: 4, dir: 'auto' }) };
    f.bio.value = full.bio || '';
    const save = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, t('common.save'));
    const sheet = openSheet(full.full_name, h('form', { class: 'stack', onSubmit: busy(save, async (e) => {
      e.preventDefault();
      const phone = normalizePhone(f.phone.value), wa = f.whatsapp.value.trim() ? normalizePhone(f.whatsapp.value) : null;
      if (!phone || (f.whatsapp.value.trim() && !wa)) return toast(t('err.invalid_phone'), 'error');
      try { await api.admin.setFlags(a.id, { full_name: f.full_name.value.trim(), phone, whatsapp: wa, bio: f.bio.value.trim() || null }); sheet.close(); toast(t('common.saved')); load(); }
      catch (ex) { toast(t(ex.key || 'err.generic'), 'error'); }
    }) }, field(t('reg.name'), f.full_name), field(t('reg.phone'), f.phone), field(t('reg.whatsapp'), f.whatsapp), field(t('reg.bio'), f.bio), save));
  }

  function addSheet() {
    const name = h('input', { class: 'input', maxlength: 80 }), phone = h('input', { class: 'input', type: 'tel', dir: 'ltr' }), wa = h('input', { class: 'input', type: 'tel', dir: 'ltr' });
    const cat = select([{ value: '', label: t('reg.pick_category') }, ...ref.categories.map((c) => ({ value: c.id, label: loc(c, 'name') }))], '');
    const nb = select([{ value: '', label: t('reg.pick_nb') }, ...ref.neighborhoods.map((n) => ({ value: n.id, label: loc(n, 'name') }))], '');
    const type = select(['fixed', 'mobile', 'both'].map((v) => ({ value: v, label: t('service.' + v) })), 'fixed');
    const lat = h('input', { class: 'input', inputmode: 'decimal', dir: 'ltr', placeholder: t('admin.lat_ph') }), lng = h('input', { class: 'input', inputmode: 'decimal', dir: 'ltr', placeholder: t('admin.lng_ph') });
    const bio = h('textarea', { class: 'textarea', rows: 3, dir: 'auto' });
    const err = h('p', { class: 'error-text', role: 'alert' });
    const save = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, t('common.save'));
    const sheet = openSheet(t('admin.add_artisan'), h('form', { class: 'stack', onSubmit: busy(save, async (e) => {
      e.preventDefault(); err.textContent = '';
      const n = ref.neighborhoods.find((x) => x.id === nb.value);
      const la = lat.value.trim() ? Number(lat.value) : n?.lat, ln = lng.value.trim() ? Number(lng.value) : n?.lng;
      try {
        await api.admin.create({ full_name: name.value.trim(), phone: normalizePhone(phone.value), whatsapp: wa.value.trim() ? normalizePhone(wa.value) : null,
          category_id: cat.value, neighborhood_id: nb.value, service_type: type.value, lat: la, lng: ln, bio: bio.value.trim(),
          service_neighborhood_ids: type.value === 'fixed' ? [] : [nb.value] });
        sheet.close(); toast(t('common.saved')); load();
      } catch (ex) { err.textContent = t(ex.key || 'err.generic'); }
    }) }, field(t('reg.name'), name), field(t('reg.phone'), phone), field(t('reg.whatsapp'), wa), field(t('search.category'), cat), field(t('filter.neighborhood'), nb),
      field(t('reg.service_model'), type), h('div', { class: 'row gap-sm' }, field('Lat', lat), field('Lng', lng)), field(t('reg.bio'), bio), err, save));
  }

  statusSel.addEventListener('change', () => { st.status = statusSel.value; st.page = 0; load(); });
  q.addEventListener('input', debounce(() => { st.q = q.value.trim(); st.page = 0; load(); }, 300));
  load();
  return h('div', { class: 'stack' }, h('div', { class: 'row between wrap' }, h('h2', null, t('admin.artisans')),
    h('button', { class: 'btn btn-primary btn-sm', type: 'button', disabled: !isSuper, onClick: addSheet }, icon('plus', 16), t('admin.add_artisan'))),
    h('div', { class: 'row wrap gap-sm' }, statusSel, q), !isSuper && h('p', { class: 'muted' }, t('admin.moderator_note')), list, pager);
}
