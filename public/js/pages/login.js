import { h } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { navigate, query } from '../core/router.js';
import * as api from '../services/api.js';
import { field, busy, toast } from '../ui/components.js';
import { normalizePhone } from '../core/validate.js';
import { refreshAuth, authState } from '../ui/layout.js';

export default async function login() {
  if (await api.auth.session()) { navigate(query().next || '/account', { replace: true }); return h('div'); }
  const next = () => { const n = query().next; return n && n.startsWith('/') && !n.startsWith('//') ? n : null; };
  const done = async () => { await refreshAuth(); navigate(next() || (authState.role ? '/admin' : '/account'), { replace: true }); };
  const err = h('p', { class: 'error-text', role: 'alert' });
  let mode = 'in', tab = 'email';
  const box = h('div', { class: 'card auth-card' });

  function draw() {
    err.textContent = '';
    const tabs = h('div', { class: 'seg', role: 'tablist' }, ['email', 'phone'].map((k) =>
      h('button', { type: 'button', role: 'tab', class: tab === k ? 'on' : '', 'aria-selected': String(tab === k), onClick: () => { tab = k; draw(); } }, t('auth.tab_' + k))));
    box.replaceChildren(h('h1', null, t(mode === 'in' ? 'auth.login' : 'auth.signup')), tabs, tab === 'email' ? emailForm() : phoneForm(), err);
  }

  function emailForm() {
    const email = h('input', { class: 'input', type: 'email', required: true, autocomplete: 'email', inputmode: 'email' });
    const pw = h('input', { class: 'input', type: 'password', required: true, minlength: 8, autocomplete: mode === 'in' ? 'current-password' : 'new-password' });
    const btn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, t(mode === 'in' ? 'auth.login' : 'auth.signup'));
    return h('form', { class: 'stack', onSubmit: busy(btn, async (e) => {
      e.preventDefault(); err.textContent = '';
      try {
        if (mode === 'in') { await api.auth.signIn(email.value.trim(), pw.value); await done(); }
        else {
          const r = await api.auth.signUp(email.value.trim(), pw.value);
          if (r.session) await done(); else { toast(t('auth.check_email')); mode = 'in'; draw(); }
        }
      } catch (ex) { err.textContent = t(ex.key || 'err.generic'); }
    }) },
      field(t('auth.email'), email), field(t('auth.password'), pw, { hint: mode === 'up' ? t('auth.password_hint') : '' }), btn,
      h('button', { class: 'link-btn', type: 'button', onClick: () => { mode = mode === 'in' ? 'up' : 'in'; draw(); } }, t(mode === 'in' ? 'auth.to_signup' : 'auth.to_login')));
  }

  function phoneForm() {
    const phone = h('input', { class: 'input', type: 'tel', inputmode: 'tel', placeholder: '06 12 34 56 78', autocomplete: 'tel', dir: 'ltr' });
    const code = h('input', { class: 'input', inputmode: 'numeric', maxlength: 8, autocomplete: 'one-time-code', dir: 'ltr' });
    const step2 = h('div', { class: 'stack', hidden: true }, field(t('auth.otp'), code));
    const btn = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, t('auth.send_code'));
    let sent = false;
    return h('form', { class: 'stack', onSubmit: busy(btn, async (e) => {
      e.preventDefault(); err.textContent = '';
      const p = normalizePhone(phone.value);
      if (!p) { err.textContent = t('err.invalid_phone'); return; }
      try {
        if (!sent) { await api.auth.sendOtp(p); sent = true; step2.hidden = false; btn.textContent = t('auth.verify'); code.focus(); toast(t('auth.code_sent')); }
        else { await api.auth.verifyOtp(p, code.value.trim()); await done(); }
      } catch (ex) { err.textContent = t(ex.key || 'err.generic'); }
    }) }, field(t('auth.phone'), phone, { hint: t('auth.phone_hint') }), step2, btn);
  }

  draw();
  return h('div', { class: 'container pad narrow' }, box);
}
