import { h, safeHref } from '../core/dom.js';
import { t, loc, getLang, fmtDate, fmtNumber } from '../core/i18n.js';
import { navigate, rerender } from '../core/router.js';
import { recent, store, guestFavs } from '../core/store.js';
import * as api from '../services/api.js';
import { mediaUrl, config } from '../services/supabase.js';
import { avatar, stars, starInput, icon, badge, verifiedBadge, toast, openSheet, field, setFieldError, busy,
  waLink, telLink, mapsLink, favButton, empty, setFieldError as _s } from '../ui/components.js';
import { pointMap } from '../ui/map.js';

const CRITERIA = ['quality', 'punctuality', 'behavior', 'value'];

export default async function profile({ params }) {
  const a = await api.getProfile(params.slug).catch(() => null);
  if (!a) return h('div', { class: 'container pad' }, empty(t('notfound.title'), t('profile.not_found'), h('a', { class: 'btn btn-primary', href: '/search', 'data-link': '' }, t('nav.search'))));

  recent.add(a);
  api.trackContact(a.id, 'profile_view');
  const favIds = (await api.favIds().catch(() => null)) || guestFavs.list();
  const cleanups = [];

  // ---- SEO (client-rendered; crawlers that execute JS see this)
  const catName = a.categories[0] ? loc(a.categories[0], 'name') : '';
  const nbName = loc(a.neighborhood, 'name');
  document.title = `${a.full_name} · ${catName} · ${nbName} — ${t('app.name')}`;
  const ld = h('script', { type: 'application/ld+json' });
  ld.textContent = JSON.stringify({
    '@context': 'https://schema.org', '@type': 'LocalBusiness', name: a.full_name, telephone: a.phone,
    areaServed: nbName + ', Meknès', url: `${config().siteUrl || location.origin}/artisan/${a.slug}`,
    ...(a.rating_count ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: a.rating_avg, reviewCount: a.rating_count } } : {}),
  }).replace(/</g, '\\u003c');
  document.head.append(ld);
  cleanups.push(() => ld.remove());

  // ---- header
  const bio = a.bio_alt && a.bio_alt_lang === getLang() ? a.bio_alt : a.bio;
  const head = h('section', { class: 'card profile-head' },
    h('div', { class: 'row gap' }, avatar(a, 84),
      h('div', { class: 'grow' },
        h('h1', null, a.full_name),
        h('div', { class: 'chips' }, a.is_verified && verifiedBadge(), a.is_sponsored && badge(t('badge.sponsored'), 'badge-sponsor'),
          a.status !== 'approved' && badge(t('status.' + a.status), 'badge-warn'),
          a.categories.map((c) => h('a', { class: 'chip', href: `/search?cat=${c.slug}`, 'data-link': '' }, loc(c, 'name')))),
        h('div', { class: 'meta' }, stars(a.rating_avg, a.rating_count, { size: 18 }),
          a.verified_review_count > 0 && h('span', { class: 'muted' }, t('reviews.verified_count', { n: fmtNumber(a.verified_review_count) })),
          h('span', { class: 'dist' }, icon('pin', 14), nbName))),
      favButton(a.id, favIds.includes(a.id))),
    a.specialties.length > 0 && h('div', { class: 'chips' }, a.specialties.map((s) => h('span', { class: 'chip chip-soft' }, loc(s, 'name')))),
    bio && h('p', { class: 'bio', lang: a.bio_alt && a.bio_alt_lang === getLang() ? getLang() : undefined }, bio),
    h('p', { class: 'muted' }, icon('tools', 16), ' ', t('service.' + a.service_type)));

  // ---- contact bar
  const share = async () => {
    const url = location.href.split('?')[0];
    api.trackContact(a.id, 'social');
    if (navigator.share) { try { await navigator.share({ title: a.full_name, url }); return; } catch { return; } }
    try { await navigator.clipboard.writeText(url); toast(t('profile.link_copied')); } catch { prompt(t('profile.share'), url); }
  };
  const actions = h('div', { class: 'action-bar' },
    h('a', { class: 'btn btn-primary', href: telLink(a.phone), onClick: () => api.trackContact(a.id, 'call') }, icon('phone', 20), t('action.call')),
    a.whatsapp && h('a', { class: 'btn btn-wa', href: waLink(a.whatsapp), target: '_blank', rel: 'noopener noreferrer', onClick: () => api.trackContact(a.id, 'whatsapp') }, icon('whatsapp', 20), t('action.whatsapp')),
    a.lat != null && h('a', { class: 'btn btn-ghost', href: mapsLink(a.lat, a.lng), target: '_blank', rel: 'noopener noreferrer', onClick: () => api.trackContact(a.id, 'directions') }, icon('navigation', 20), t('action.directions')),
    h('button', { class: 'btn btn-ghost', type: 'button', onClick: share }, icon('share', 20), t('profile.share')));

  // ---- portfolio
  const gallery = (photos) => h('div', { class: 'gallery' }, photos.map((p) =>
    h('button', { type: 'button', class: 'thumb', 'aria-label': p.caption || t('profile.open_photo'), onClick: () => lightbox(p) },
      h('img', { src: mediaUrl(p.thumb), alt: p.caption || '', loading: 'lazy', decoding: 'async', width: 240, height: 180 }))));
  const lightbox = (p) => openSheet(p.caption || a.full_name, h('img', { class: 'full', src: mediaUrl(p.path), alt: p.caption || '' }));
  const portfolio = (a.photos.length || a.projects.some((p) => p.photos.length)) ? h('section', { class: 'card' }, h('h2', null, t('profile.portfolio')),
    a.photos.length > 0 && gallery(a.photos),
    a.projects.filter((p) => p.photos.length).map((p) => h('div', { class: 'project' }, h('h3', null, p.title), p.description && h('p', { class: 'muted' }, p.description), gallery(p.photos)))) : null;

  // ---- location & coverage
  const areas = a.service_areas.map((s) => s.neighborhood_id ? loc(s, 'name') : t('profile.radius_km', { n: fmtNumber(Math.round(s.radius_m / 1000)) }));
  let mapCtl = null;
  const where = h('section', { class: 'card' }, h('h2', null, t('profile.location')),
    a.address_hint && h('p', null, icon('pin', 16), ' ', a.address_hint),
    a.lat != null && (mapCtl = pointMap({ lat: a.lat, lng: a.lng })).el,
    a.lat != null && !a.exact_location && h('p', { class: 'muted' }, t('profile.approx_location')),
    areas.length > 0 && h('div', null, h('h3', null, t('profile.coverage')), h('div', { class: 'chips' }, areas.map((x) => h('span', { class: 'chip chip-soft' }, x)))));
  if (mapCtl) cleanups.push(() => mapCtl.destroy());

  // ---- social links
  const links = a.links.length ? h('section', { class: 'card' }, h('h2', null, t('profile.links')),
    h('div', { class: 'chips' }, a.links.map((l) => h('a', { class: 'chip chip-link', href: safeHref(l.url), target: '_blank', rel: 'noopener noreferrer nofollow ugc',
      onClick: () => api.trackContact(a.id, 'social') }, icon(l.platform, 16), t('platform.' + l.platform),
      l.status === 'verified' && h('span', { class: 'v-dot', title: t('badge.link_verified') }, icon('check', 14)))))) : null;

  // ---- reviews
  const reviewBox = h('section', { class: 'card', id: 'reviews' }, h('div', { class: 'row between wrap' }, h('h2', null, t('reviews.title')),
    h('div', { class: 'row gap-sm' },
      h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onClick: () => requestSheet() }, t('reviews.request')),
      h('button', { class: 'btn btn-primary btn-sm', type: 'button', onClick: () => reviewSheet() }, icon('star', 16), t('reviews.write')))),
    a.rating_count > 0 && h('div', { class: 'criteria' }, CRITERIA.filter((k) => a.criteria_avg?.[k]).map((k) =>
      h('div', { class: 'crit' }, h('span', null, t('criteria.' + k)), h('div', { class: 'bar' }, h('i', { style: `width:${a.criteria_avg[k] * 20}%` })), h('b', null, fmtNumber(a.criteria_avg[k], { maximumFractionDigits: 1 }))))),
    a.reviews.length === 0 ? h('p', { class: 'muted' }, t('reviews.none'))
      : h('ul', { class: 'reviews' }, a.reviews.map((r) => h('li', { class: 'review' },
          h('div', { class: 'row between' }, h('b', null, r.author_name || t('reviews.anonymous')), h('span', { class: 'muted' }, fmtDate(r.created_at))),
          h('div', { class: 'row gap-sm' }, stars(r.overall, 1), r.verified ? h('span', { class: 'badge badge-ok' }, icon('check', 12), t('reviews.verified')) : h('span', { class: 'badge' }, t('reviews.unverified'))),
          r.comment && h('p', { dir: 'auto' }, r.comment),
          h('button', { class: 'link-btn', type: 'button', onClick: () => reportSheet('review', r.id) }, icon('flag', 14), t('report.action'))))));

  function reviewSheet() {
    const codes = store.get('codes', {});
    const ratings = {};
    const name = h('input', { class: 'input', maxlength: 60, autocomplete: 'nickname' });
    const comment = h('textarea', { class: 'textarea', rows: 4, maxlength: 1000, dir: 'auto' });
    const code = h('input', { class: 'input', inputmode: 'numeric', maxlength: 8, value: codes[a.id] || '', autocomplete: 'off' });
    const submit = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, t('reviews.submit'));
    const err = h('p', { class: 'error-text', role: 'alert' });
    const form = h('form', { class: 'stack', onSubmit: busy(submit, async (e) => {
      e.preventDefault(); err.textContent = '';
      if (CRITERIA.some((k) => !ratings[k])) { err.textContent = t('reviews.rate_all'); return; }
      try {
        const res = await api.submitReview({ artisan: a.id, ratings, comment: comment.value.trim(), author: name.value.trim(), code: code.value.trim() });
        sheet.close(); toast(t(res?.status === 'published' ? 'reviews.published' : 'reviews.pending'));
        if (res?.status === 'published') rerender();
      } catch (ex) { err.textContent = t(ex.key || 'err.generic'); }
    }) },
      CRITERIA.map((k) => h('div', { class: 'field' }, h('label', null, t('criteria.' + k), h('span', { class: 'muted' }, ' · ' + t('criteria.weight', { n: { quality: 40, punctuality: 25, behavior: 20, value: 15 }[k] }))),
        starInput(k, 0, (v) => { ratings[k] = v; }))),
      field(t('reviews.name'), name, { hint: t('reviews.name_hint') }), field(t('reviews.comment'), comment),
      field(t('reviews.code'), code, { hint: t('reviews.code_hint') }), err, submit);
    const sheet = openSheet(t('reviews.write'), form);
  }

  async function requestSheet() {
    const body = h('div', { class: 'stack' }, h('p', null, t('request.intro')));
    const go = h('button', { class: 'btn btn-primary btn-block', type: 'button' }, t('request.create'));
    go.addEventListener('click', busy(go, async () => {
      try {
        const code = await api.requestService(a.id);
        const codes = store.get('codes', {}); codes[a.id] = code; store.set('codes', codes);
        body.replaceChildren(h('p', null, t('request.code_is')), h('div', { class: 'code' }, code), h('p', { class: 'muted' }, t('request.next')));
      } catch (ex) { toast(t(ex.key || 'err.generic'), 'error'); }
    }));
    body.append(go);
    openSheet(t('reviews.request'), body);
  }

  function reportSheet(type, id) {
    const reason = h('select', { class: 'select' }, ['spam', 'fake', 'offensive', 'wrong_info', 'other'].map((r) => h('option', { value: r }, t('report.' + r))));
    const details = h('textarea', { class: 'textarea', rows: 3, maxlength: 500 });
    const submit = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, t('report.submit'));
    const sheet = openSheet(t('report.title'), h('form', { class: 'stack', onSubmit: busy(submit, async (e) => {
      e.preventDefault();
      try { await api.submitReport(type, id, reason.value, details.value.trim()); sheet.close(); toast(t('report.thanks')); }
      catch (ex) { toast(t(ex.key || 'err.generic'), 'error'); }
    }) }, field(t('report.reason'), reason), field(t('report.details'), details), submit));
  }

  const reportLink = h('p', { class: 'center' }, h('button', { class: 'link-btn', type: 'button', onClick: () => reportSheet('artisan', a.id) }, icon('flag', 14), t('report.artisan')));

  const page = h('div', { class: 'container pad stack profile' }, head, actions, portfolio, where, links, reviewBox, reportLink);
  return { node: page, cleanup: () => cleanups.forEach((f) => f()) };
}
