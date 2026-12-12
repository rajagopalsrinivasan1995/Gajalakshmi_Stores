import { randomBytes } from 'node:crypto';

const setupCookie = 'gs_customer_setup';
const sessionCookie = 'gs_customer';
const jwtPattern = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const mobilePattern = /^(?:\+91[ -]?)?[6-9]\d{9}$/;
const authUrl = process.env.SUPABASE_URL?.replace(/\/+$/, '');
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;

function problem(status, code) {
  throw Object.assign(new Error(code), { status, code });
}

function todayInIndia() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}

function profileOf(user) {
  const data = user?.user_metadata;
  if (!user?.email_confirmed_at || !user.email || data?.store_customer !== true || typeof data.username !== 'string') return null;
  return {
    username: data.username,
    email: user.email,
    mobile: typeof data.mobile === 'string' ? data.mobile : '',
    dateOfBirth: typeof data.date_of_birth === 'string' ? data.date_of_birth : ''
  };
}

function emailOf(input) {
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  if (email.length > 254 || !emailPattern.test(email)) problem(400, 'invalidEmail');
  return email;
}

function ageOfSession(result, max) {
  if (!Number.isFinite(result.expires_in)) return max;
  return Math.max(1, Math.min(max, Math.floor(result.expires_in)));
}

function readCookie(req, name) {
  const pair = req.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  const value = pair?.slice(name.length + 1);
  return value && jwtPattern.test(value) ? value : undefined;
}

async function authRequest(path, { method = 'GET', body, token } = {}) {
  if (!authUrl || !publishableKey) problem(503, 'customerAuthSetup');
  let response;
  try {
    response = await fetch(`${authUrl}/auth/v1${path}`, {
      method,
      headers: {
        apikey: publishableKey,
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(12_000)
    });
  } catch {
    problem(503, 'customerAuthUnavailable');
  }
  const result = response.status === 204 ? {} : (await response.json().catch(() => null)) ?? {};
  if (response.status === 429) problem(429, 'tooManyAttempts');
  return { status: response.status, ok: response.ok, data: result, code: result?.code || result?.error_code };
}

function validateSignup(input) {
  const username = typeof input.username === 'string' ? input.username.trim().normalize('NFC') : '';
  const mobile = typeof input.mobile === 'string' ? input.mobile.trim() : '';
  const dateOfBirth = typeof input.dateOfBirth === 'string' ? input.dateOfBirth : '';
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N}_. -]{1,39}$/u.test(username)) problem(400, 'invalidUsername');
  if (!mobilePattern.test(mobile)) problem(400, 'invalidMobile');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) || dateOfBirth < '1900-01-01' || dateOfBirth > todayInIndia()) problem(400, 'invalidBirthDate');
  const date = new Date(`${dateOfBirth}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== dateOfBirth) problem(400, 'invalidBirthDate');
  return { username, mobile: mobile.slice(-10), date_of_birth: dateOfBirth, store_customer: true };
}

export function customerRoutes({ json, readJson, cookieAttrs }) {
  function cookie(res, name, token, age) {
    if (token && (token.length > 3700 || !jwtPattern.test(token))) problem(502, 'customerAuthUnavailable');
    res.appendHeader('Set-Cookie', `${name}=${token || ''}; Max-Age=${age}; ${cookieAttrs}`);
  }

  const routes = {
    async 'POST/register'(req, res) {
      const input = await readJson(req);
      const email = emailOf(input);
      const data = validateSignup(input);
      const settings = await authRequest('/settings');
      if (!settings.ok || settings.data.mailer_autoconfirm !== false) problem(503, 'customerAuthSetup');
      // Supabase sends the confirmation link. The shopper never sees this temporary password.
      const password = `${randomBytes(30).toString('base64url')}!aA7`;
      const signup = await authRequest('/signup', { method: 'POST', body: { email, password, data } });
      if (signup.data.access_token) problem(503, 'customerAuthSetup');
      if (!signup.ok && !['user_already_exists', 'email_exists'].includes(signup.code)) problem(502, 'customerEmailUnavailable');
      return json(res, 202, { accepted: true });
    },
    async 'POST/resend'(req, res) {
      const email = emailOf(await readJson(req));
      // Recovery works if the old setup link was redeemed before a password was chosen.
      const result = await authRequest('/recover', { method: 'POST', body: { email } });
      if (!result.ok && result.code !== 'user_not_found') problem(502, 'customerEmailUnavailable');
      return json(res, 202, { accepted: true });
    },
    async 'POST/verify'(req, res) {
      const { tokenHash } = await readJson(req);
      if (typeof tokenHash !== 'string' || !/^[A-Za-z0-9_-]{25,128}$/.test(tokenHash)) problem(400, 'setupLinkInvalid');
      const result = await authRequest('/verify', { method: 'POST', body: { type: 'email', token_hash: tokenHash } });
      if (!result.ok || !result.data.access_token || !profileOf(result.data.user)) problem(400, 'setupLinkInvalid');
      cookie(res, setupCookie, result.data.access_token, ageOfSession(result.data, 600));
      return json(res, 200, { verified: true });
    },
    async 'GET/setup-session'(req, res) {
      return json(res, 200, { verified: Boolean(readCookie(req, setupCookie)) });
    },
    async 'POST/password'(req, res) {
      const { password } = await readJson(req);
      const token = readCookie(req, setupCookie);
      if (!token) problem(401, 'setupLinkInvalid');
      if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password) > 72 || !password.trim()) problem(400, 'customerWeakPassword');
      const updated = await authRequest('/user', { method: 'PUT', token, body: { password } });
      if (updated.status === 401 || updated.status === 403) problem(401, 'setupLinkInvalid');
      if (['weak_password', 'same_password', 'validation_failed'].includes(updated.code)) problem(400, 'customerWeakPassword');
      if (!updated.ok) problem(502, 'customerAuthUnavailable');
      cookie(res, setupCookie, null, 0);
      cookie(res, sessionCookie, null, 0);
      return json(res, 200, { saved: true });
    },
    async 'POST/login'(req, res) {
      const input = await readJson(req);
      const email = emailOf(input);
      const { password } = input;
      if (typeof password !== 'string' || !password || Buffer.byteLength(password) > 72) problem(401, 'customerBadLogin');
      const result = await authRequest('/token?grant_type=password', { method: 'POST', body: { email, password } });
      if (result.status >= 500) problem(503, 'customerAuthUnavailable');
      const customer = profileOf(result.data.user);
      if (!result.ok || !customer || !result.data.access_token) problem(401, 'customerBadLogin');
      cookie(res, sessionCookie, result.data.access_token, ageOfSession(result.data, 3600));
      return json(res, 200, { customer });
    },
    async 'GET/session'(req, res) {
      const token = readCookie(req, sessionCookie);
      if (!token) return json(res, 200, { customer: null });
      const result = await authRequest('/user', { token });
      if (result.status >= 500) problem(503, 'customerAuthUnavailable');
      const customer = result.ok ? profileOf(result.data) : null;
      if (!customer) cookie(res, sessionCookie, null, 0);
      return json(res, 200, { customer });
    },
    async 'POST/logout'(req, res) {
      const token = readCookie(req, sessionCookie);
      if (token) await authRequest('/logout?scope=local', { method: 'POST', token }).catch(() => {});
      cookie(res, sessionCookie, null, 0);
      cookie(res, setupCookie, null, 0);
      return json(res, 200, { customer: null });
    }
  };

  return (req, res, pathname) => {
    const route = routes[`${req.method}/${pathname.slice('/api/customer/'.length)}`];
    if (!route) problem(404, 'invalidRequest');
    return route(req, res);
  };
}
