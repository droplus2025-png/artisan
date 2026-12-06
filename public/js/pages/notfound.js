import { h } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { empty } from '../ui/components.js';

export default function () {
  return h('div', { class: 'container pad' },
    empty(t('notfound.title'), t('notfound.body'), h('a', { class: 'btn btn-primary', href: '/', 'data-link': '' }, t('nav.home'))));
}
