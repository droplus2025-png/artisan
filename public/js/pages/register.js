// Artisan registration: 3 short steps, mobile-first. Everything is validated again by the database.
import { h } from '../core/dom.js';
import { t, loc } from '../core/i18n.js';
import { navigate } from '../core/router.js';
import * as api from '../services/api.js';
import { field, select, busy, toast, icon, setFieldError } from '../ui/components.js';
import { normalizePhone, validSocialUrl, guessPlatform, PLATFORMS } from '../core/validate.js';
import { getPosition, nearestNeighborhood } from '../services/geo.js';
import { pointMap, MEKNES } from '../ui/map.js';
import { prepareImage, uploadImage } from '../services/media.js';

const MAX_PHOTOS = 8;

export default async function register() {
  const session = await api.auth.session();
  if (!session) {
    return h('div', { class: 'container pad narrow' }, h('div', { class: 'card stack' }, h('h1', null, t('reg.title')), h('p', null, t('reg.need_account')),
      h('a', { class: 'btn btn-primary', href: '/login?next=/register', 'data-link': '' }, t('auth.login_or_signup'))));
  }
  const existing = await api.myArtisan();
  if (existing) { navigate('/account', { replace: true }); return h('div'); }
  const ref = await api.loadRef();
  if (ref.settings.require_phone_verification === true && !session.user.phone) {
    return h('div', { class: 'container pad narrow' }, h('div', { class: 'card stack' }, h('h1', null, t('reg.title')), h('p', null, t('reg.need_phone')),
      h('a', { class: 'btn btn-primary', href: '/login?next=/register', 'data-link': '' }, t('auth.tab_phone'))));
  }

  const S = { lat: null, lng: null, nb: '', photos: [], avatar: null, links: [] };
  // ---- step 1: identity & trade
  const name = h('input', { class: 'input', maxlength: 80, autocomplete: 'name', required: true });
  const phone = h('input', { class: 'input', type: 'tel', inputmode: 'tel', placeholder: '06 12 34 56 78', dir: 'ltr', autocomplete: 'tel' });
  const sameWa = h('input', { type: 'checkbox', checked: true });
  const wa = h('input', { class: 'input', type: 'tel', inputmode: 'tel', dir: 'ltr', disabled: true });
  sameWa.addEventListener('change', () => { wa.disabled = sameWa.checked; });
  const cat = select([{ value: '', label: t('reg.pick_category') }, ...ref.categories.map((c) => ({ value: c.id, label: loc(c, 'name') }))], '');
  const specBox = h('div', { class: 'checks' });
  cat.addEventListener('change', () => {
    specBox.replaceChildren(...ref.specialties.filter((s) => s.category_id === cat.value).map((s) =>
      h('label', { class: 'check' }, h('input', { type: 'checkbox', value: s.id }), loc(s, 'name'))));
  });
  const step1 = h('div', { class: 'stack' },
    field(t('reg.name'), name), field(t('reg.phone'), phone, { hint: t('reg.phone_hint') }),
    h('label', { class: 'check' }, sameWa, t('reg.wa_same')), field(t('reg.whatsapp'), wa),
    field(t('search.category'), cat), h('div', null, h('label', null, t('search.specialty')), specBox));

  // ---- step 2: where & how
  const types = ['fixed', 'mobile', 'both'].map((v, i) => h('label', { class: 'check radio' }, h('input', { type: 'radio', name: 'stype', value: v, checked: i === 0 }), t('service.' + v)));
  const nb = select([{ value: '', label: t('reg.pick_nb') }, ...ref.neighborhoods.map((n) => ({ value: n.id, label: loc(n, 'name') }))], '');
  const hint = h('input', { class: 'input', maxlength: 200 });
  const exact = h('input', { type: 'checkbox', checked: true });
  const locMsg = h('p', { class: 'muted', role: 'status' });
  const picker = pointMap({ picker: true, onPick: (la, ln) => setPoint(la, ln, false) });
  function setPoint(la, ln, moveMap = true) {
    S.lat = Math.round(la * 1e5) / 1e5; S.lng = Math.round(ln * 1e5) / 1e5;
    if (moveMap) picker.set(S.lat, S.lng);
    locMsg.textContent = t('reg.point_set');
    const n = nearestNeighborhood(ref.neighborhoods, S.lat, S.lng);
    if (n && !nb.value) nb.value = n.id;
  }
  const gps = h('button', { class: 'btn btn-ghost', type: 'button' }, icon('locate', 18), t('reg.use_gps'));
  gps.addEventListener('click', busy(gps, async () => { try { const p = await getPosition(); setPoint(p.lat, p.lng); } catch (e) { locMsg.textContent = t(e.key) + ' ' + t('reg.tap_map'); } }));
  nb.addEventListener('change', () => { const n = ref.neighborhoods.find((x) => x.id === nb.value); if (n && S.lat == null) { setPoint(n.lat, n.lng); } });
  const covBox = h('div', { class: 'checks' }, ref.neighborhoods.map((n) => h('label', { class: 'check' }, h('input', { type: 'checkbox', value: n.id }), loc(n, 'name'))));
  const radius = select([{ value: '', label: t('reg.no_radius') }, ...[2, 5, 10, 20].map((k) => ({ value: k * 1000, label: k + ' km' }))], '');
  const cover = h('div', { class: 'stack', hidden: true }, h('h3', null, t('reg.coverage')), h('p', { class: 'muted' }, t('reg.coverage_hint')), covBox, field(t('reg.radius'), radius));
  const stype = () => types.map((l) => l.firstChild).find((i) => i.checked).value;
  types.forEach((l) => l.firstChild.addEventListener('change', () => { cover.hidden = stype() === 'fixed'; }));
  const step2 = h('div', { class: 'stack' }, h('div', { class: 'stack' }, h('label', null, t('reg.service_model')), ...types),
    field(t('filter.neighborhood'), nb), h('div', { class: 'row wrap' }, gps), locMsg, picker.el,
    field(t('reg.address_hint'), hint), h('label', { class: 'check' }, exact, t('reg.exact')), cover);

  // ---- step 3: about, links, photos
  const bio = h('textarea', { class: 'textarea', rows: 5, maxlength: 1000, dir: 'auto' });
  const linkList = h('div', { class: 'stack' });
  const linkUrl = h('input', { class: 'input', type: 'url', placeholder: 'https://facebook.com/…', dir: 'ltr' });
  const addLink = h('button', { class: 'btn btn-ghost btn-sm', type: 'button' }, icon('plus', 16), t('reg.add_link'));
  addLink.addEventListener('click', () => {
    const url = linkUrl.value.trim(); if (!url) return;
    const platform = guessPlatform(url);
    if (!validSocialUrl(platform, url)) { setFieldError(linkUrl, t('err.invalid_link')); return; }
    setFieldError(linkUrl, ''); S.links.push({ platform, url }); linkUrl.value = ''; drawLinks();
  });
  const drawLinks = () => linkList.replaceChildren(...S.links.map((l, i) => h('div', { class: 'row between chip' }, h('span', { dir: 'ltr' }, l.url),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.delete'), onClick: () => { S.links.splice(i, 1); drawLinks(); } }, icon('x', 16)))));
  const photoInput = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: true, class: 'sr-only', id: 'ph' });
  const grid = h('div', { class: 'gallery' });
  const drawPhotos = () => grid.replaceChildren(...S.photos.map((p, i) => h('div', { class: 'thumb' + (S.avatar === i ? ' is-avatar' : '') },
    h('img', { src: p.url, alt: '' }),
    h('button', { type: 'button', class: 'mini', onClick: () => { S.avatar = S.avatar === i ? null : i; drawPhotos(); } }, S.avatar === i ? t('reg.avatar_on') : t('reg.avatar_set')),
    h('button', { type: 'button', class: 'icon-btn x', 'aria-label': t('common.delete'), onClick: () => { URL.revokeObjectURL(p.url); S.photos.splice(i, 1); if (S.avatar === i) S.avatar = null; else if (S.avatar > i) S.avatar--; drawPhotos(); } }, icon('x', 14)))));
  photoInput.addEventListener('change', async () => {
    for (const f of [...photoInput.files]) {
      if (S.photos.length >= MAX_PHOTOS) { toast(t('reg.max_photos', { n: MAX_PHOTOS }), 'error'); break; }
      try { const prepared = await prepareImage(f); S.photos.push({ prepared, url: URL.createObjectURL(prepared.thumb) }); }
      catch (e) { toast(t(e.key || 'err.file_type'), 'error'); }
    }
    photoInput.value = ''; drawPhotos();
  });
  const step3 = h('div', { class: 'stack' }, field(t('reg.bio'), bio, { hint: t('reg.bio_hint') }),
    h('div', null, h('label', null, t('reg.links')), h('p', { class: 'muted' }, t('reg.links_hint')), linkList,
      field('', linkUrl), addLink),
    h('div', null, h('label', { for: 'ph' }, t('reg.photos')), h('p', { class: 'muted' }, t('reg.photos_hint', { n: MAX_PHOTOS })),
      h('label', { class: 'btn btn-ghost', for: 'ph' }, icon('camera', 18), t('reg.add_photos')), photoInput, grid));

  // ---- wizard
  const steps = [step1, step2, step3];
  let i = 0;
  const err = h('p', { class: 'error-text', role: 'alert' });
  const dots = h('ol', { class: 'steps' }, steps.map((_, k) => h('li', null, t('reg.step_' + (k + 1)))));
  const back = h('button', { class: 'btn btn-ghost', type: 'button', onClick: () => go(i - 1) }, t('common.back'));
  const nextBtn = h('button', { class: 'btn btn-primary', type: 'button' }, t('common.next'));

  function validate(k) {
    if (k === 0) {
      if (name.value.trim().length < 2) return setFieldError(name, t('err.invalid_name')), false;
      setFieldError(name, '');
      if (!normalizePhone(phone.value)) return setFieldError(phone, t('err.invalid_phone')), false;
      setFieldError(phone, '');
      if (!sameWa.checked && wa.value && !normalizePhone(wa.value)) return setFieldError(wa, t('err.invalid_whatsapp')), false;
      if (!cat.value) return setFieldError(cat, t('reg.pick_category')), false;
      setFieldError(cat, '');
    }
    if (k === 1) {
      if (!nb.value) return setFieldError(nb, t('reg.pick_nb')), false;
      setFieldError(nb, '');
      if (S.lat == null) { const n = ref.neighborhoods.find((x) => x.id === nb.value); if (n) setPoint(n.lat, n.lng); }
      if (stype() !== 'fixed' && !covBox.querySelector('input:checked') && !radius.value) { err.textContent = t('err.coverage_required'); return false; }
    }
    err.textContent = ''; return true;
  }
  function go(n) {
    if (n > i && !validate(i)) return;
    i = Math.max(0, Math.min(steps.length - 1, n));
    steps.forEach((s, k) => { s.hidden = k !== i; });
    [...dots.children].forEach((d, k) => { d.className = k === i ? 'on' : k < i ? 'done' : ''; });
    back.hidden = i === 0; nextBtn.textContent = i === steps.length - 1 ? t('reg.submit') : t('common.next');
    window.scrollTo(0, 0);
  }
  nextBtn.addEventListener('click', busy(nextBtn, async () => {
    if (i < steps.length - 1) return go(i + 1);
    if (!validate(0) || !validate(1)) return;
    const payload = {
      full_name: name.value.trim(), phone: normalizePhone(phone.value), whatsapp: sameWa.checked ? normalizePhone(phone.value) : (normalizePhone(wa.value) || null),
      category_id: cat.value, specialty_ids: [...specBox.querySelectorAll('input:checked')].map((x) => x.value),
      service_type: stype(), neighborhood_id: nb.value, lat: S.lat, lng: S.lng, address_hint: hint.value.trim(), is_public_exact: exact.checked,
      service_neighborhood_ids: stype() === 'fixed' ? [] : [...covBox.querySelectorAll('input:checked')].map((x) => x.value),
      service_radius_m: stype() === 'fixed' || !radius.value ? null : Number(radius.value),
      bio: bio.value.trim(), bio_lang: undefined, links: S.links,
    };
    try {
      const res = await api.registerArtisan(payload);
      const id = res.id || res;
      let failed = 0;
      for (let k = 0; k < S.photos.length; k++) {
        try {
          const up = await uploadImage(id, S.photos[k].prepared);
          await api.addPhoto({ artisan_id: id, ...up });
          if (S.avatar === k) await api.updateArtisan(id, { avatar_path: up.thumb_path });
        } catch { failed++; }
      }
      if (failed) toast(t('reg.photos_failed', { n: failed }), 'error');
      toast(t('reg.done'));
      navigate('/account', { replace: true });
    } catch (e) { err.textContent = t(e.key || 'err.generic'); }
  }));

  const page = h('div', { class: 'container pad narrow' }, h('h1', null, t('reg.title')), h('p', { class: 'muted' }, t('reg.intro')), dots,
    h('form', { class: 'card stack', onSubmit: (e) => e.preventDefault() }, ...steps, err, h('div', { class: 'row between' }, back, nextBtn)));
  go(0);
  return { node: page, cleanup: () => { picker.destroy(); S.photos.forEach((p) => URL.revokeObjectURL(p.url)); } };
}
