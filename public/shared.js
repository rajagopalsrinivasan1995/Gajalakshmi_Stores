import { categoryIcon, icon, words } from './ui.js';

export { icon, categoryIcon };
export const site = document.querySelector('#site');
export const panel = document.querySelector('#panel');
export function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
export function persist(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch {}
}
export let language = load('gs-language', 'en') === 'ta' ? 'ta' : 'en';
export const t = (key, values = {}) => (words[key] || words.serverError)[language === 'ta' ? 1 : 0]
  .replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match);
function setPageLanguage() {
  document.documentElement.lang = language;
  document.title = t('brand');
}
setPageLanguage();
export function toggleLanguage() {
  language = language === 'ta' ? 'en' : 'ta';
  persist('gs-language', language);
  setPageLanguage();
}
export const local = (product, key) => product[`${key}${language === 'ta' ? 'Ta' : 'En'}`];
export const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
export const money = (paise) => inr.format(paise / 100).replace(/\.00$/, '');
export const countLabel = (n) => n === 1 ? t('itemOne') : t('itemCount', { n });

export async function api(path, method = 'GET', body) {
  let response;
  try {
    response = await fetch(path, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  } catch {
    throw new Error('serverError');
  }
  let data;
  try { data = await response.json(); }
  catch { throw new Error('serverError'); }
  if (!response.ok) throw new Error(data.error || 'serverError');
  return data;
}

export function brand() {
  return `<a href="/" class="brand" aria-label="${t('brand')}">
    <img src="./assets/mark.svg" alt="" width="44" height="44">
    <span>${language === 'ta' ? 'கஜலட்சுமி <small>ஸ்டோர்ஸ்</small>' : 'Gajalakshmi <small>STORES</small>'}</span>
  </a>`;
}
export function languageButton() {
  return `<button type="button" class="utility-button language" data-action="language" aria-label="${t('language')} · ${language === 'en' ? 'தமிழ்' : 'English'}">
    ${icon('globe')} <span>English</span><span class="language-divider">/</span><span lang="ta">தமிழ்</span>
  </button>`;
}
export function imageOf(product, lazy = true) {
  return product.image
    ? `<img class="${product.image.includes('/assets/') ? 'sample-photo' : 'uploaded-photo'}" src="${escape(product.image.startsWith('/assets/') ? `.${product.image}` : product.image)}" alt="" ${lazy ? 'loading="lazy"' : ''} decoding="async">`
    : `<span class="photo-placeholder" aria-hidden="true">${icon('image')}</span>`;
}
export function openPanel(title, content, appearance = '') {
  panel.className = appearance;
  panel.innerHTML = `<header class="panel-header"><h2 id="panel-title">${escape(title)}</h2><button type="button" data-action="close" class="icon-button" aria-label="${t('close')}">${icon('close')}</button></header>${content}`;
  if (!panel.open) panel.showModal();
}
export const closePanel = () => panel.close();
panel.addEventListener('cancel', (event) => {
  if (panel.querySelector('[type=submit]:disabled')) event.preventDefault();
});
panel.addEventListener('click', (event) => {
  if (event.target !== panel || panel.querySelector('[type=submit]:disabled')) return;
  const rect = panel.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closePanel();
});

let toastTimer;
export function toast(key, isError = false) {
  const element = document.querySelector('#toast');
  element.innerHTML = `${icon(isError ? 'close' : 'check')}<span>${escape(t(key))}</span>`;
  element.className = isError ? 'visible error-toast' : 'visible';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { element.className = ''; }, 3600);
}
export function formError(form, key) {
  form.querySelector('[data-form-error]').textContent = key ? t(key === 'emptyCart' ? 'emptyCartError' : key) : '';
}
export function busy(form, isBusy) {
  const button = form.querySelector('[type=submit]');
  if (isBusy) {
    button.dataset.label = button.innerHTML;
    button.textContent = t('processing');
  } else if (button.dataset.label) {
    button.innerHTML = button.dataset.label;
  }
  button.disabled = isBusy;
}
export function focusAction(target) {
  const { action, id, step } = target?.dataset || {};
  if (!action) return;
  const scope = panel.open ? panel : site;
  const next = Array.from(scope.querySelectorAll('[data-action]')).find((item) => item.dataset.action === action && item.dataset.id === id && item.dataset.step === step && !item.disabled);
  next?.focus({ preventScroll: true });
}
