// Super-admin: categories/specialties, neighborhoods and ranking/policy settings (no code changes needed).
import { h } from '../../core/dom.js';
import { t, loc } from '../../core/i18n.js';
import * as api from '../../services/api.js';
import { toast, openSheet, field, busy, icon, confirmDialog, badge } from '../../ui/components.js';

const slugify = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const ICONS = ['droplet', 'zap', 'paint', 'saw', 'brick', 'snow', 'flame', 'wrench', 'plug', 'key', 'grid', 'square', 'leaf', 'sparkle', 'tools', 'more'];

/** Generic name editor for categories and specialties. */
function nameSheet(table, row, base, onDone, withIcon) {
  const ar = h('input', { class: 'input', value: row?.name_ar || '', dir: 'rtl', required: true }), fr = h('input', { class: 'input', value: row?.name_fr || '', required: true });
  const slug = h('input', { class: 'input', value: row?.slug || '', dir: 'ltr', pattern: '[a-z0-9-]+' });
  const ic = h('select', { class: 'select' }, ICONS.map((i) => h('option', { value: i, selected: i === (row?.icon || 'tools') }, i)));
  const save = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, t('common.save'));
  const sheet = openSheet(t(row ? 'common.edit' : 'common.add'), h('form', { class: 'stack', onSubmit: busy(save, async (e) => {
    e.preventDefault();
    try {
      await api.admin.save(table, { ...base, ...(row?.id ? { id: row.id } : {}), name_ar: ar.value.trim(), name_fr: fr.value.trim(),
        slug: slug.value.trim() || slugify(fr.value), ...(withIcon ? { icon: ic.value } : {}), ...(row ? {} : { sort_order: 9999 }) });
      sheet.close(); toast(t('common.saved')); onDone();
    } catch (ex) { toast(t(ex.key || 'err.generic'), 'error'); }
  }) }, field(t('admin.name_ar'), ar), field(t('admin.name_fr'), fr), field('Slug', slug, { hint: t('admin.slug_hint') }), withIcon && field(t('admin.icon'), ic), save));
}

export async function categories() {
  const root = h('div', { class: 'stack' });
  const open = new Set();
  async function draw() {
    await api.loadRef(true);
    const ref = await api.loadRef();
    const cats = ref.allCategories, specs = ref.allSpecialties;
    const move = async (arr, i, d) => { const j = i + d; if (j < 0 || j >= arr.length) return; const c = [...arr]; [c[i], c[j]] = [c[j], c[i]]; await api.admin.reorder(arr === cats ? 'categories' : 'specialties', c); draw(); };
    const toggle = async (table, r) => { try { await api.admin.save(table, { id: r.id, is_active: !r.is_active }); draw(); } catch (e) { toast(t(e.key || 'err.generic'), 'error'); } };
    const del = async (table, r) => { if (!(await confirmDialog(t('common.confirm_delete')))) return; try { await api.admin.remove(table, r.id); draw(); } catch (e) { toast(t('admin.cannot_delete'), 'error'); } };
    const controls = (table, arr, r, i, onEdit) => h('div', { class: 'row gap-sm' },
      h('button', { class: 'icon-btn', 'aria-label': t('admin.move_up'), onClick: () => move(arr, i, -1) }, icon('up', 16)),
      h('button', { class: 'icon-btn', 'aria-label': t('admin.move_down'), onClick: () => move(arr, i, 1) }, icon('down', 16)),
      h('button', { class: 'btn btn-ghost btn-sm', onClick: () => toggle(table, r) }, r.is_active ? t('admin.disable') : t('admin.enable')),
      h('button', { class: 'icon-btn', 'aria-label': t('common.edit'), onClick: onEdit }, icon('edit', 16)),
      h('button', { class: 'icon-btn', 'aria-label': t('common.delete'), onClick: () => del(table, r) }, icon('trash', 16)));
    root.replaceChildren(h('div', { class: 'row between' }, h('h2', null, t('admin.categories')),
      h('button', { class: 'btn btn-primary btn-sm', onClick: () => nameSheet('categories', null, {}, draw, true) }, icon('plus', 16), t('common.add'))),
      ...cats.map((c, i) => {
        const mine = specs.filter((s) => s.category_id === c.id);
        return h('div', { class: 'card stack' + (c.is_active ? '' : ' off') },
          h('div', { class: 'row between wrap' }, h('div', { class: 'row gap-sm' }, icon(c.icon, 22), h('b', null, loc(c, 'name')), !c.is_active && badge(t('admin.disabled'))), controls('categories', cats, c, i, () => nameSheet('categories', c, {}, draw, true))),
          h('button', { class: 'link-btn', onClick: () => { open.has(c.id) ? open.delete(c.id) : open.add(c.id); draw(); } }, t('admin.specialties_n', { n: mine.length })),
          open.has(c.id) && h('div', { class: 'stack sub' }, mine.map((s, k) => h('div', { class: 'row between wrap' }, h('span', { class: s.is_active ? '' : 'muted' }, loc(s, 'name')), controls('specialties', mine, s, k, () => nameSheet('specialties', s, { category_id: c.id }, draw)))),
            h('button', { class: 'btn btn-ghost btn-sm', onClick: () => nameSheet('specialties', null, { category_id: c.id }, draw) }, icon('plus', 16), t('admin.add_specialty'))));
      }));
  }
  await draw(); return root;
}

export async function neighborhoods() {
  const root = h('div', { class: 'stack' });
  async function draw() {
    const ref = await api.loadRef(true);
    const edit = (n) => {
      const f = { ar: h('input', { class: 'input', value: n?.name_ar || '', dir: 'rtl' }), fr: h('input', { class: 'input', value: n?.name_fr || '' }),
        slug: h('input', { class: 'input', value: n?.slug || '', dir: 'ltr' }), lat: h('input', { class: 'input', value: n?.lat ?? '', dir: 'ltr', inputmode: 'decimal' }),
        lng: h('input', { class: 'input', value: n?.lng ?? '', dir: 'ltr', inputmode: 'decimal' }), r: h('input', { class: 'input', value: n?.radius_m ?? 1500, type: 'number', min: 200, step: 100 }),
        on: h('input', { type: 'checkbox', checked: n ? n.is_active : true }) };
      const save = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, t('common.save'));
      const sheet = openSheet(n ? loc(n, 'name') : t('common.add'), h('form', { class: 'stack', onSubmit: busy(save, async (e) => {
        e.preventDefault();
        try { await api.admin.saveNeighborhood({ id: n?.id, slug: f.slug.value.trim() || slugify(f.fr.value), name_ar: f.ar.value, name_fr: f.fr.value, lat: Number(f.lat.value), lng: Number(f.lng.value), radius_m: Number(f.r.value), is_active: f.on.checked }); sheet.close(); toast(t('common.saved')); draw(); }
        catch (ex) { toast(t(ex.key || 'err.generic'), 'error'); }
      }) }, field(t('admin.name_ar'), f.ar), field(t('admin.name_fr'), f.fr), field('Slug', f.slug), h('div', { class: 'row gap-sm' }, field('Lat', f.lat), field('Lng', f.lng)),
        field(t('admin.radius_m'), f.r), h('label', { class: 'check' }, f.on, t('admin.enable')), save));
    };
    root.replaceChildren(h('div', { class: 'row between' }, h('h2', null, t('admin.neighborhoods')), h('button', { class: 'btn btn-primary btn-sm', onClick: () => edit(null) }, icon('plus', 16), t('common.add'))),
      h('p', { class: 'muted' }, t('admin.nb_note')),
      ...ref.allNeighborhoods.map((n) => { const p = ref.neighborhoods.find((x) => x.id === n.id) || n; return h('div', { class: 'card row between wrap' + (n.is_active ? '' : ' off') },
        h('div', null, h('b', null, loc(n, 'name')), h('div', { class: 'muted', dir: 'ltr' }, p.lat != null ? `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}` : '—')), h('button', { class: 'icon-btn', 'aria-label': t('common.edit'), onClick: () => edit({ ...n, lat: p.lat, lng: p.lng }) }, icon('edit', 16))); }));
  }
  await draw(); return root;
}

export async function settings() {
  const rows = Object.fromEntries((await api.admin.settings()).map((s) => [s.key, s.value]));
  const root = h('div', { class: 'stack' }, h('h2', null, t('admin.settings')), h('p', { class: 'muted' }, t('admin.ranking_note')));
  const numberBlock = (key, labelKey) => {
    const cur = rows[key] || {};
    const inputs = Object.entries(cur).map(([k, v]) => [k, h('input', { class: 'input', type: 'number', step: '0.01', min: 0, value: v, dir: 'ltr' })]);
    const save = h('button', { class: 'btn btn-primary', type: 'submit' }, t('common.save'));
    return h('form', { class: 'card stack', onSubmit: busy(save, async (e) => {
      e.preventDefault();
      try { await api.admin.saveSetting(key, Object.fromEntries(inputs.map(([k, el]) => [k, Number(el.value)]))); toast(t('common.saved')); } catch (ex) { toast(t(ex.key || 'err.generic'), 'error'); }
    }) }, h('h3', null, t(labelKey)), h('div', { class: 'filters-grid' }, inputs.map(([k, el]) => field(k, el))), save);
  };
  const flag = (key, labelKey, prop) => {
    const cb = h('input', { type: 'checkbox', checked: prop ? !!rows[key]?.[prop] : rows[key] === true });
    cb.addEventListener('change', async () => {
      try { await api.admin.saveSetting(key, prop ? { ...(rows[key] || {}), [prop]: cb.checked } : cb.checked); rows[key] = prop ? { ...(rows[key] || {}), [prop]: cb.checked } : cb.checked; toast(t('common.saved')); }
      catch (ex) { cb.checked = !cb.checked; toast(t(ex.key || 'err.generic'), 'error'); }
    });
    return h('label', { class: 'check card' }, cb, t(labelKey));
  };
  root.append(numberBlock('ranking', 'admin.ranking'), numberBlock('review_weights', 'admin.review_weights'), numberBlock('search_defaults', 'admin.search_defaults'),
    flag('review_policy', 'admin.unverified_needs_approval', 'unverified_requires_approval'), flag('require_phone_verification', 'admin.require_phone'));
  return root;
}
