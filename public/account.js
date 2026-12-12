import { api, brand, busy, escape, formError, icon, languageButton, site, t, toggleLanguage } from './shared.js';

export async function startAccount() {
  const setupPage = location.pathname.startsWith('/account/setup');
  const params = new URLSearchParams(location.search);
  const fragment = new URLSearchParams(location.hash.slice(1));
  let tokenHash = fragment.get('token_hash');
  let setupVerified = false;
  let customer;
  let view = setupPage ? 'setup' : params.get('mode') === 'create' ? 'create' : params.get('mode') === 'resend' ? 'resend' : 'login';
  let savedPassword = params.get('password') === 'saved';
  let values = {};
  let loading = true;
  const dateLimit = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());

  if (view === 'setup' && !tokenHash) {
    render();
    try { ({ verified: setupVerified } = await api('/api/customer/setup-session')); }
    catch {}
  } else if (!setupPage) {
    render();
    try { ({ customer } = await api('/api/customer/session')); }
    catch {}
  }
  loading = false;
  render();

  function render() {
    site.innerHTML = `<header class="admin-header">
      <div class="utility"><div class="wrap utility-inner">
        <a href="/" class="utility-button">${icon('back')}${t('backStore')}</a>${languageButton()}
      </div></div>
      <div class="wrap header-main">${brand()}</div>
    </header>
    <main class="login-main wrap">
      <section class="login-card account-card" aria-labelledby="account-title">
        ${loading ? `<p class="empty-state">${t('loading')}</p>` : content()}
      </section>
    </main>`;
  }

  function input(label, name, options = '') {
    const value = name === 'password' || name === 'confirm' ? '' : escape(values[name]);
    return `<label>${t(label)}<input name="${name}" ${options} value="${value}" required></label>`;
  }

  function emailInput() {
    return input('email', 'email', 'type="email" autocomplete="email" maxlength="254"');
  }

  function heading(title, glyph, hint) {
    return `<span class="empty-icon">${icon(glyph)}</span><h1 id="account-title">${t(title)}</h1>${hint ? `<p>${t(hint)}</p>` : ''}`;
  }

  function form(kind, fields, submit) {
    return `<form class="customer-form" data-kind="${kind}">
      ${fields}<p class="form-error" role="alert" data-form-error></p>
      <button class="button primary full" type="submit">${t(submit)}${icon('arrow')}</button>
    </form>`;
  }

  function link(mode, label) {
    return `<a class="button secondary full account-link" href="/account${mode === 'login' ? '' : `?mode=${mode}`}">${t(label)}</a>`;
  }

  function content() {
    if (view === 'setup') {
      if (!tokenHash && !setupVerified) {
        return `${heading('setPassword', 'lock', 'setupLinkInvalid')}${link('resend', 'resendLink')}`;
      }
      return `${heading('setPassword', 'lock', 'passwordSetupHint')}
        ${form('setup', `${input('password', 'password', 'type="password" autocomplete="new-password" minlength="8" maxlength="72"')}
        ${input('confirmPassword', 'confirm', 'type="password" autocomplete="new-password" minlength="8" maxlength="72"')}`, 'setPassword')}
        ${link('resend', 'resendLink')}`;
    }
    if (customer) {
      return `${heading('myAccount', 'user')}
        <dl class="account-details">
          <div><dt>${t('username')}</dt><dd>${escape(customer.username)}</dd></div>
          <div><dt>${t('email')}</dt><dd>${escape(customer.email)}</dd></div>
          <div><dt>${t('phone')}</dt><dd>${escape(customer.mobile)}</dd></div>
          <div><dt>${t('birthDate')}</dt><dd>${escape(customer.dateOfBirth)}</dd></div>
        </dl>
        <a href="/" class="button primary full">${t('continue')}${icon('arrow')}</a>
        ${form('logout', '', 'signOut')}`;
    }
    if (view === 'create') {
      return `${heading('createAccount', 'user', 'registerHint')}
        ${form('create', `${emailInput()}
        ${input('username', 'username', 'type="text" autocomplete="username" minlength="2" maxlength="40"')}
        ${input('phone', 'mobile', 'type="tel" autocomplete="tel" inputmode="tel" maxlength="16"')}
        ${input('birthDate', 'dateOfBirth', `type="date" autocomplete="bday" min="1900-01-01" max="${dateLimit}"`)}`, 'sendSetupLink')}
        ${link('login', 'customerLogin')}`;
    }
    if (view === 'resend') {
      return `${heading('resendLink', 'mail', 'resendHint')}${form('resend', emailInput(), 'sendSetupLink')}${link('login', 'customerLogin')}`;
    }
    if (view === 'sent') {
      return `${heading('checkEmail', 'mail', 'signupSent')}${form('resend', emailInput(), 'resendLink')}${link('login', 'customerLogin')}`;
    }
    return `${heading('customerLogin', 'user', 'customerLoginHint')}
      ${savedPassword ? `<p role="status" class="account-notice">${t('passwordSet')}</p>` : ''}
      ${form('login', `${emailInput()}${input('password', 'password', 'type="password" autocomplete="current-password" maxlength="72"')}`, 'customerLogin')}
      ${link('create', 'createAccount')}`;
  }

  site.addEventListener('input', (event) => {
    const { name, value } = event.target;
    if (['email', 'username', 'mobile', 'dateOfBirth'].includes(name)) values[name] = value;
  });

  site.addEventListener('click', (event) => {
    if (!event.target.closest('[data-action=language]') || site.querySelector('form button:disabled')) return;
    const current = site.querySelector('form');
    const password = current?.elements.namedItem('password')?.value;
    const confirm = current?.elements.namedItem('confirm')?.value;
    toggleLanguage();
    render();
    const translated = site.querySelector('form');
    if (password) translated.elements.namedItem('password').value = password;
    if (confirm) translated.elements.namedItem('confirm').value = confirm;
    site.querySelector('[data-action=language]').focus();
  });

  site.addEventListener('submit', async (event) => {
    const current = event.target;
    if (!current.matches('.customer-form')) return;
    event.preventDefault();
    if (current.querySelector('[type=submit]').disabled) return;
    const data = Object.fromEntries(new FormData(current));
    const { kind } = current.dataset;
    formError(current);
    if (kind === 'setup' && data.password !== data.confirm) {
      formError(current, 'passwordMismatch');
      return;
    }
    busy(current, true);
    try {
      if (kind === 'setup') {
        if (!setupVerified) {
          await api('/api/customer/verify', 'POST', { tokenHash });
          setupVerified = true;
          tokenHash = null;
          history.replaceState(null, '', '/account/setup');
        }
        await api('/api/customer/password', 'POST', { password: data.password });
        location.replace('/account?password=saved');
        return;
      }
      if (kind === 'create' || kind === 'resend') {
        await api(`/api/customer/${kind === 'create' ? 'register' : 'resend'}`, 'POST', data);
        values = { email: data.email };
        view = 'sent';
      } else if (kind === 'login') {
        ({ customer } = await api('/api/customer/login', 'POST', data));
        savedPassword = false;
        history.replaceState(null, '', '/account');
      } else if (kind === 'logout') {
        await api('/api/customer/logout', 'POST');
        customer = null;
        values = {};
        view = 'login';
        history.replaceState(null, '', '/account');
      }
      render();
      site.querySelector('#account-title').setAttribute('tabindex', '-1');
      site.querySelector('#account-title').focus();
    } catch (error) {
      formError(current, error.message);
    } finally {
      busy(current, false);
    }
  });
}
