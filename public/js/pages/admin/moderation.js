import { h, safeHref } from '../../core/dom.js';
import { t, fmtDate } from '../../core/i18n.js';
import * as api from '../../services/api.js';
import { badge, toast, empty, icon, stars } from '../../ui/components.js';
import { mediaUrl } from '../../services/supabase.js';

const guard = (fn, after) => async (...a) => { try { await fn(...a); toast(t('common.saved')); after(); } catch (e) { toast(t(e.key || 'err.generic'), 'error'); } };
const who = (a) => h('a', { href: `/artisan/${a?.slug}`, 'data-link': '' }, a?.full_name || '—');
function list(title, rows, render, emptyText) {
  return h('div', { class: 'stack' }, h('h2', null, title), rows.length ? h('div', { class: 'stack' }, rows.map(render)) : empty(emptyText || t('admin.nothing')));
}
const tabs = (opts, cur, go) => h('div', { class: 'seg' }, opts.map((o) => h('button', { type: 'button', class: o === cur ? 'on' : '', onClick: () => go(o) }, t('admin.st_' + o))));

export async function photos() {
  const root = h('div');
  const draw = async (status = 'pending') => {
    const rows = await api.admin.photos(status); const again = () => draw(status);
    root.replaceChildren(tabs(['pending', 'approved', 'rejected'], status, draw), list(t('admin.photos'), rows, (p) => h('div', { class: 'card row gap' },
      h('a', { href: mediaUrl(p.storage_path), target: '_blank', rel: 'noopener noreferrer' }, h('img', { class: 'thumb-lg', src: mediaUrl(p.thumb_path), alt: '', loading: 'lazy' })),
      h('div', { class: 'grow stack' }, who(p.artisan), h('span', { class: 'muted' }, fmtDate(p.created_at)),
        h('div', { class: 'row gap-sm' },
          status !== 'approved' && h('button', { class: 'btn btn-primary btn-sm', onClick: guard(() => api.admin.setPhoto(p.id, 'approved'), again) }, t('admin.approve')),
          status !== 'rejected' && h('button', { class: 'btn btn-ghost btn-sm', onClick: guard(() => api.admin.setPhoto(p.id, 'rejected'), again) }, t('admin.reject')))))));
  };
  await draw(); return root;
}

export async function links() {
  const root = h('div');
  const draw = async (status = 'unverified') => {
    const rows = await api.admin.links(status); const again = () => draw(status);
    root.replaceChildren(tabs(['unverified', 'verified', 'flagged'], status, draw), list(t('admin.links'), rows, (l) => h('div', { class: 'card stack' },
      h('div', { class: 'row between wrap' }, who(l.artisan), badge(t('platform.' + l.platform))),
      h('a', { href: safeHref(l.url), target: '_blank', rel: 'noopener noreferrer nofollow', dir: 'ltr' }, l.url),
      h('div', { class: 'row gap-sm' },
        status !== 'verified' && h('button', { class: 'btn btn-primary btn-sm', onClick: guard(() => api.admin.setLink(l.id, 'verified'), again) }, icon('check', 16), t('admin.verify')),
        status !== 'flagged' && h('button', { class: 'btn btn-ghost btn-sm', onClick: guard(() => api.admin.setLink(l.id, 'flagged'), again) }, icon('flag', 16), t('admin.flag'))))));
  };
  await draw(); return root;
}

export async function reviews() {
  const root = h('div');
  const draw = async (status = 'pending') => {
    const rows = await api.admin.reviews(status); const again = () => draw(status);
    root.replaceChildren(tabs(['pending', 'published', 'hidden'], status, draw), list(t('admin.reviews'), rows, (r) => h('div', { class: 'card stack' },
      h('div', { class: 'row between wrap' }, who(r.artisan), stars(r.overall, 1), r.verified ? badge(t('reviews.verified'), 'badge-ok') : badge(t('reviews.unverified'))),
      h('b', null, r.author_name || t('reviews.anonymous')), r.comment && h('p', { dir: 'auto' }, r.comment), h('span', { class: 'muted' }, fmtDate(r.created_at)),
      h('div', { class: 'row gap-sm' },
        status !== 'published' && h('button', { class: 'btn btn-primary btn-sm', onClick: guard(() => api.admin.setReview(r.id, 'published'), again) }, t('admin.publish')),
        status !== 'hidden' && h('button', { class: 'btn btn-ghost btn-sm', onClick: guard(() => api.admin.setReview(r.id, 'hidden'), again) }, t('admin.hide'))))));
  };
  await draw(); return root;
}

export async function reports() {
  const root = h('div');
  const draw = async (status = 'open') => {
    const rows = await api.admin.reports(status); const again = () => draw(status);
    root.replaceChildren(tabs(['open', 'resolved', 'dismissed'], status, draw), list(t('admin.reports'), rows, (r) => h('div', { class: 'card stack' },
      h('div', { class: 'row between wrap' }, badge(t('admin.target_' + r.target_type)), badge(t('report.' + r.reason), 'badge-warn'), h('span', { class: 'muted' }, fmtDate(r.created_at))),
      r.details && h('p', { dir: 'auto' }, r.details), h('code', { class: 'muted' }, r.target_id),
      status === 'open' && h('div', { class: 'row gap-sm wrap' },
        r.target_type === 'review' && h('button', { class: 'btn btn-ghost btn-sm', onClick: guard(async () => { await api.admin.setReview(r.target_id, 'hidden'); await api.admin.setReport(r.id, 'resolved'); }, again) }, t('admin.hide_review')),
        h('button', { class: 'btn btn-primary btn-sm', onClick: guard(() => api.admin.setReport(r.id, 'resolved'), again) }, t('admin.resolve')),
        h('button', { class: 'btn btn-ghost btn-sm', onClick: guard(() => api.admin.setReport(r.id, 'dismissed'), again) }, t('admin.dismiss'))))));
  };
  await draw(); return root;
}
