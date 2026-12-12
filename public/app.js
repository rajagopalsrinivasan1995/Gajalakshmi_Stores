import {
  api, brand, busy, categoryIcon, closePanel, countLabel, escape, focusAction, formError,
  icon, imageOf, languageButton, load, local, money, openPanel, panel, persist, site, t, toast, toggleLanguage
} from './shared.js';
import { staticCatalog } from './catalog.js';

if (/^\/admin\/?$/.test(location.pathname)) {
  const { startAdmin } = await import('./admin.js');
  startAdmin();
} else if (/^\/account(?:\/setup)?\/?$/.test(location.pathname)) {
  const { startAccount } = await import('./account.js');
  startAccount();
} else {
  startStore();
}

function startStore() {
  let products = [];
  let categories = [];
  let rules = { freeDeliveryThreshold: 49900, deliveryFee: 3900 };
  let ready = false;
  let failed = false;
  let filter = 'all';
  let search = '';
  let sort = 'featured';
  let drawer = '';
  let detailId;
  let customer = {};
  let requestId;
  let orderResult;
  let accountName;
  const savedCart = load('gs-cart', {});
  let cart = new Map(
    Object.entries(savedCart && typeof savedCart === 'object' ? savedCart : {}).filter(
      ([id, quantity]) => /^[a-z0-9-]{1,40}$/.test(id) && Number.isInteger(quantity) && quantity > 0 && quantity <= 99
    )
  );
  const savedWish = load('gs-wish', []);
  const wish = new Set(Array.isArray(savedWish) ? savedWish.filter((id) => typeof id === 'string') : []);
  const saveCart = () => persist('gs-cart', Object.fromEntries(cart));
  const cartCount = () => Array.from(cart.values()).reduce((total, n) => total + n, 0);
  const productById = (id) => products.find((product) => product.id === id);
  const cartProducts = () => products.filter((product) => cart.has(product.id));
  const subtotal = () => cartProducts().reduce((total, product) => total + product.price * cart.get(product.id), 0);
  const delivery = () => subtotal() >= rules.freeDeliveryThreshold ? 0 : rules.deliveryFee;

  async function loadCatalog() {
    try {
      const { products: items, categories: options, ...fees } = await api('/api/catalog');
      products = items;
      categories = options;
      rules = fees;
      ready = true;
      failed = false;
      const available = new Set(products.map((product) => product.id));
      cart = new Map(Array.from(cart).filter(([id]) => available.has(id)));
      saveCart();
    } catch {
      if (location.hostname.endsWith('github.io')) {
        const { products: items, categories: options, ...fees } = staticCatalog;
        products = items;
        categories = options;
        rules = fees;
        ready = true;
        failed = false;
      } else {
        failed = true;
      }
    }
  }

  function renderPage() {
    const threshold = money(rules.freeDeliveryThreshold);
    site.innerHTML = `
      <header class="store-header">
        <div class="utility"><div class="wrap utility-inner">
          <span class="delivery-message">${icon('truck')} ${escape(t('deliveryStrip', { amount: threshold }))}</span>
          <div class="utility-actions">${languageButton()}<span class="utility-rule"></span><button type="button" class="utility-button" data-action="admin">${icon('lock')} ${t('adminLogin')}</button></div>
        </div></div>
        <div class="wrap header-main">
          ${brand()}
          <form class="search-box" role="search">
            ${icon('search')}<input id="search" type="search" placeholder="${t('search')}" aria-label="${t('search')}" value="${escape(search)}" autocomplete="off">
            <button class="search-clear icon-button" type="button" data-action="clear" aria-label="${t('clear')}" ${search ? '' : 'hidden'}>${icon('close')}</button>
          </form>
          <div class="header-actions">
            <a href="/account" class="header-action account-trigger" aria-label="${t('myAccount')}">${icon('user')}<span id="account-label">${escape(accountName || t('account'))}</span></a>
            <button type="button" data-action="wish-view" class="header-action" aria-label="${t('wishlist')}">${icon('heart')}<span>${t('wishlist')}</span></button>
            <button type="button" data-action="cart" class="header-action cart-trigger" aria-label="${t('cart')}" aria-describedby="cart-count"><span class="cart-glyph">${icon('cart')}<span id="cart-count" class="counter">${cartCount()}</span></span><span>${t('cart')}</span></button>
          </div>
        </div>
        <div class="category-bar"><nav class="wrap categories" aria-label="${t('category')}">${categoryNavigation()}</nav></div>
      </header>
      <main class="wrap">
        <section class="hero" aria-labelledby="hero-title">
          <div class="hero-content">
            <p class="hero-label"><span></span>${t('heroLabel')}</p>
            <h1 id="hero-title">${t('heroTitle')}<br><em>${t('heroAccent')}</em></h1>
            <p class="hero-text">${t('heroDescription')}</p>
            <button type="button" class="button hero-button" data-action="shop">${t('shopNow')}${icon('arrow')}</button>
          </div>
        </section>
        <section class="benefits">
          ${benefit('leaf', 'quality', t('qualityNote'))}
          ${benefit('truck', 'freeDelivery', t('deliveryNote', { amount: threshold }))}
          ${benefit('cash', 'payOnDelivery', t('paymentNote'))}
        </section>
        <section id="catalog" class="catalog" aria-labelledby="catalog-title"></section>
      </main>
      <footer class="footer"><div class="wrap footer-inner">${brand()}<button type="button" class="footer-admin" data-action="admin">${icon('lock')}${t('adminLogin')}</button></div></footer>`;
    renderCatalog();
  }

  function benefit(glyph, title, description) {
    return `<div class="benefit"><span class="benefit-icon">${icon(glyph)}</span><div><strong>${t(title)}</strong><p>${escape(description)}</p></div></div>`;
  }

  function categoryNavigation() {
    return ['all', ...categories, 'deals'].map((key) => `<button type="button" class="category-link ${key} ${key === filter ? 'active' : ''}" data-action="category" data-id="${key}" aria-pressed="${key === filter}">${icon(categoryIcon[key])}<span>${t(key)}</span></button>`).join('');
  }

  function showCatalog() {
    document.querySelector('#catalog').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  function selectFilter(key) {
    filter = key;
    search = '';
    document.querySelector('#search').value = '';
    document.querySelector('.search-clear').hidden = true;
    document.querySelector('.categories').innerHTML = categoryNavigation();
    renderCatalog();
    showCatalog();
  }

  function renderCatalog() {
    const catalog = document.querySelector('#catalog');
    const query = search.toLowerCase().trim().normalize('NFC');
    const items = products.filter((item) => {
      if (filter === 'deals' && !(item.mrp > item.price)) return false;
      if (filter === 'wishlist' && !wish.has(item.id)) return false;
      if (categories.includes(filter) && item.category !== filter) return false;
      return !query || [item.nameEn, item.nameTa, item.unitEn, item.unitTa, item.descriptionEn, item.descriptionTa, t(item.category)]
        .some((value) => value.toLowerCase().includes(query));
    });
    if (sort !== 'featured') items.sort((a, b) => sort === 'low' ? a.price - b.price : b.price - a.price);
    const heading = query ? 'searchResults' : filter === 'all' ? 'popular' : filter;
    catalog.innerHTML = `<div class="catalog-header">
      <div><h2 id="catalog-title">${t(heading)}</h2>${ready && !failed ? `<p>${countLabel(items.length)}</p>` : ''}</div>
      ${ready && !failed ? `<label class="sort"><span>${t('sort')}</span><select id="sort">${['featured', 'low', 'high'].map((key) => `<option value="${key}" ${key === sort ? 'selected' : ''}>${t(key)}</option>`).join('')}</select></label>` : ''}
    </div>
    ${failed ? `<div class="empty-state"><p>${t('serverError')}</p><button class="button primary" type="button" data-action="retry">${t('retry')}</button></div>` : !ready ? `<p class="empty-state">${t('loading')}</p>` :
      items.length ? `<div class="product-grid">${items.map(card).join('')}</div>` :
        `<div class="empty-state"><span class="empty-icon">${icon(filter === 'wishlist' ? 'heart' : 'search')}</span><h3>${t(filter === 'wishlist' ? 'emptyWish' : 'nothing')}</h3>${filter === 'wishlist' ? '' : `<p>${t('trySearch')}</p>`}<button class="button secondary" type="button" data-action="shop">${t('browse')}</button></div>`}`;
  }

  function amount(product) {
    return `<div class="product-price"><strong>${money(product.price)}</strong>${product.mrp > product.price ? `<del>${money(product.mrp)}</del>` : ''}</div>`;
  }

  function addControl(product, label = 'add') {
    const quantity = cart.get(product.id);
    if (quantity) return stepper(product.id, quantity);
    return `<button class="button add-button" type="button" data-action="qty" data-id="${product.id}" data-step="1" aria-label="${escape(`${t('addCart')} · ${local(product, 'name')}`)}">${icon('plus')}${t(label)}</button>`;
  }

  function stepper(id, quantity) {
    return `<div class="stepper">
      <button type="button" data-action="qty" data-id="${id}" data-step="-1" aria-label="${t('minus')}">${icon('minus')}</button>
      <span>${quantity}</span>
      <button type="button" data-action="qty" data-id="${id}" data-step="1" aria-label="${t('plus')}" ${quantity >= 99 ? 'disabled' : ''}>${icon('plus')}</button>
    </div>`;
  }

  function card(product) {
    const isWished = wish.has(product.id);
    const discount = product.mrp > product.price ? Math.floor((1 - product.price / product.mrp) * 100 + 1e-8) : 0;
    const name = escape(local(product, 'name'));
    return `<article class="product-card">
      <div class="product-media">
        <button type="button" class="product-photo" data-action="detail" data-id="${product.id}" aria-label="${name}">${imageOf(product)}</button>
        ${discount ? `<span class="discount">${t('off', { n: discount })}</span>` : ''}
        <button type="button" data-action="wish" data-id="${product.id}" class="wish-button ${isWished ? 'wished' : ''}" aria-pressed="${isWished}" aria-label="${t(isWished ? 'removeWish' : 'addWish')}">${icon('heart')}</button>
      </div>
      <div class="product-info">
        <h3><button type="button" data-action="detail" data-id="${product.id}">${name}</button></h3>
        <p class="unit">${escape(local(product, 'unit'))}</p>
        <div class="card-price-row">${amount(product)}${addControl(product)}</div>
      </div>
    </article>`;
  }

  function openDetail(id) {
    const product = productById(id);
    if (!product) return;
    drawer = 'detail';
    detailId = id;
    const description = local(product, 'description');
    openPanel(local(product, 'name'), `<div class="panel-body detail-body">
      <div class="detail-image">${imageOf(product, false)}</div>
      <p class="unit">${t(product.category)} · ${escape(local(product, 'unit'))}</p>
      ${description ? `<p class="detail-description">${escape(description)}</p>` : ''}
      <div class="card-price-row">${amount(product)}${addControl(product, 'addCart')}</div>
    </div>`);
  }

  function summary() {
    const fee = delivery();
    return `<dl class="summary"><div><dt>${t('subtotal')}</dt><dd>${money(subtotal())}</dd></div><div><dt>${t('delivery')}</dt><dd>${fee ? money(fee) : t('free')}</dd></div><div class="summary-total"><dt>${t('total')}</dt><dd>${money(subtotal() + fee)}</dd></div></dl>`;
  }

  function openCart() {
    drawer = 'cart';
    const items = cartProducts();
    const content = items.length ? `<div class="panel-body cart-items">${items.map((item) => `<article class="cart-item">
        <div class="cart-thumb">${imageOf(item, false)}</div>
        <div class="cart-product"><h3>${escape(local(item, 'name'))}</h3><span class="unit">${escape(local(item, 'unit'))} · ${money(item.price)}</span><button type="button" class="text-button" data-action="remove-line" data-id="${item.id}">${t('remove')}</button></div>
        ${stepper(item.id, cart.get(item.id))}
      </article>`).join('')}</div><div class="panel-foot">${summary()}<button type="button" class="button primary full" data-action="checkout">${t('checkout')}${icon('arrow')}</button></div>` :
      `<div class="empty-state"><span class="empty-icon">${icon('cart')}</span><h3>${t('emptyCart')}</h3><button class="button primary" type="button" data-action="browse">${t('browse')}</button></div>`;
    openPanel(t('cart'), content, 'drawer');
  }

  function openCheckout() {
    if (!cartProducts().length) return openCart();
    drawer = 'checkout';
    requestId ||= crypto.randomUUID();
    openPanel(t('checkout'), `<form id="checkout-form" class="panel-body checkout-form">
      <button type="button" class="text-button back-link" data-action="cart">${icon('back')}${t('cart')}</button>
      <label>${t('customerName')}<input name="name" autocomplete="name" required maxlength="100" value="${escape(customer.name)}"></label>
      <label>${t('phone')}<input type="tel" name="phone" autocomplete="tel" inputmode="tel" required maxlength="20" value="${escape(customer.phone)}"></label>
      <label>${t('address')}<textarea name="address" autocomplete="street-address" required maxlength="500" rows="3">${escape(customer.address)}</textarea></label>
      <label>${t('pin')}<input name="postalCode" autocomplete="postal-code" inputmode="numeric" pattern="[0-9]{6}" required maxlength="6" value="${escape(customer.postalCode)}"></label>
      <div class="payment-line">${icon('cash')}${t('payOnDelivery')}</div>
      ${summary()}
      <p class="form-error" data-form-error role="alert"></p>
      <button type="submit" class="button primary full">${t('place')}${icon('arrow')}</button>
    </form>`, 'drawer');
  }

  function openSuccess() {
    drawer = 'success';
    openPanel(t('placed'), `<div class="panel-body order-success"><span class="empty-icon">${icon('check')}</span><p>${t('orderNumber')}</p><strong>${escape(orderResult.id)}</strong>
      <p>${t('orderPayment', { amount: money(orderResult.total) })}</p><button type="button" class="button primary" data-action="browse">${t('continue')}</button></div>`);
  }

  function updateCart(id, step, button) {
    if (!productById(id)) return;
    const prior = cart.get(id) ?? 0;
    const quantity = Math.max(0, Math.min(99, prior + step));
    if (quantity) cart.set(id, quantity);
    else cart.delete(id);
    requestId = undefined;
    saveCart();
    document.querySelector('#cart-count').textContent = cartCount();
    renderCatalog();
    if (panel.open && drawer === 'cart') openCart();
    if (panel.open && drawer === 'detail') openDetail(detailId);
    focusAction(button);
    if (!prior && quantity) toast('added');
  }

  document.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    if (panel.contains(button) && panel.querySelector('[type=submit]:disabled')) return;
    const { action, id, step } = button.dataset;
    switch (action) {
      case 'language': toggleLanguage(); renderPage(); focusAction(button); break;
      case 'category': selectFilter(id); focusAction(button); break;
      case 'wish-view': selectFilter('wishlist'); break;
      case 'shop': selectFilter('all'); break;
      case 'clear':
        search = '';
        document.querySelector('#search').value = '';
        button.hidden = true;
        document.querySelector('#search').focus();
        renderCatalog();
        break;
      case 'wish':
        if (wish.has(id)) wish.delete(id);
        else wish.add(id);
        persist('gs-wish', Array.from(wish));
        renderCatalog();
        focusAction(button);
        break;
      case 'qty': updateCart(id, Number(step), button); break;
      case 'remove-line': updateCart(id, -99, button); break;
      case 'detail': openDetail(id); break;
      case 'cart': openCart(); break;
      case 'checkout': openCheckout(); break;
      case 'close': closePanel(); break;
      case 'browse': closePanel(); selectFilter('all'); break;
      case 'retry': await loadCatalog(); renderPage(); break;
      case 'admin':
        if (location.hostname.endsWith('github.io')) {
          event.preventDefault();
          openPanel(t('adminLogin'), `<p>${t('adminUnavailable')}</p>`);
        } else {
          location.assign('/admin');
        }
        break;
    }
  });

  document.addEventListener('input', (event) => {
    if (event.target.id === 'search') {
      search = event.target.value;
      filter = 'all';
      document.querySelector('.categories').innerHTML = categoryNavigation();
      document.querySelector('.search-clear').hidden = !search;
      renderCatalog();
    }
    if (event.target.form?.id === 'checkout-form') {
      customer = Object.fromEntries(new FormData(event.target.form));
      requestId = crypto.randomUUID();
    }
  });
  document.addEventListener('change', (event) => {
    if (event.target.id === 'sort') {
      sort = event.target.value;
      renderCatalog();
      document.querySelector('#sort').focus({ preventScroll: true });
    }
  });

  document.addEventListener('submit', async (event) => {
    const form = event.target;
    if (form.classList.contains('search-box')) {
      event.preventDefault();
      showCatalog();
      return;
    }
    if (form.id !== 'checkout-form') return;
    event.preventDefault();
    if (form.querySelector('[type=submit]').disabled) return;
    busy(form, true);
    formError(form);
    customer = Object.fromEntries(new FormData(form));
    try {
      orderResult = await api('/api/orders', 'POST', {
        ...customer, requestId,
        items: cartProducts().map(({ id, price }) => ({ id, price, quantity: cart.get(id) }))
      });
      cart.clear();
      saveCart();
      requestId = undefined;
      customer = {};
      document.querySelector('#cart-count').textContent = 0;
      renderCatalog();
      openSuccess();
    } catch (error) {
      if (error.message === 'cartChanged') {
        await loadCatalog();
        document.querySelector('#cart-count').textContent = cartCount();
        renderCatalog();
        requestId = undefined;
        openCart();
        toast(error.message, true);
      } else {
        formError(form, error.message);
      }
    } finally {
      busy(form, false);
    }
  });

  const loading = loadCatalog();
  renderPage();
  api('/api/customer/session').then(({ customer }) => {
    if (!customer) return;
    accountName = customer.username;
    document.querySelector('#account-label').textContent = accountName;
  }).catch(() => {});
  loading.then(() => {
    const searchInput = document.querySelector('#search');
    const focused = document.activeElement === searchInput;
    renderPage();
    if (focused) document.querySelector('#search').focus({ preventScroll: true });
    if (drawer === 'cart' && panel.open) openCart();
  });
}
