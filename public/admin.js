import {
  api, brand, busy, closePanel, countLabel, escape, focusAction, formError, icon, imageOf,
  language, languageButton, local, money, openPanel, panel, site, t, toast, toggleLanguage
} from './shared.js';

export function startAdmin() {
  let authenticated = false;
  let loading = true;
  let pageError;
  let products = [];
  let categories = [];
  let orders = [];
  let tab = 'products';
  let photo;
  let previewUrl;

  function render() {
    site.innerHTML = `<header class="admin-header">
      <div class="utility"><div class="wrap utility-inner">
        <a href="/" class="utility-button">${icon('back')}${t('backStore')}</a>${languageButton()}
      </div></div>
      <div class="wrap header-main">${brand()}${authenticated ? `<button type="button" class="button secondary" data-action="logout">${icon('exit')}${t('signOut')}</button>` : ''}</div>
    </header>
    ${loading ? `<main class="wrap"><p class="empty-state">${t('loading')}</p></main>` :
      !authenticated ? loginPage() :
        `<main class="wrap admin-main">
          <h1>${t('dashboard')}</h1>
          <nav class="admin-tabs" aria-label="${t('dashboard')}">
            ${['products', 'orders'].map((key) => `<button type="button" class="button ${tab === key ? 'primary' : 'secondary'}" data-action="tab" data-id="${key}" aria-pressed="${tab === key}">${icon(key === 'products' ? 'box' : 'cart')}${t(key)}</button>`).join('')}
          </nav>
          ${pageError ? `<div class="empty-state"><p>${t(pageError)}</p><button class="button secondary" type="button" data-action="refresh">${t('retry')}</button></div>` :
            tab === 'products' ? productList() : orderList()}
        </main>`}`;
  }

  function loginPage() {
    return `<main class="login-main wrap">
      <section class="login-card">
        <span class="empty-icon">${icon('lock')}</span>
        <h1>${t('adminLogin')}</h1><p>${t('loginHint')}</p>
        <form id="login-form">
          <label>${t('username')}<input name="username" autocomplete="username" required maxlength="64"></label>
          <label>${t('password')}<input name="password" type="password" autocomplete="current-password" required maxlength="256"></label>
          <p class="form-error" role="alert" data-form-error>${pageError ? t(pageError) : ''}</p>
          <button type="submit" class="button primary full">${t('signIn')}${icon('arrow')}</button>
        </form>
      </section>
    </main>`;
  }

  function productList() {
    return `<section class="management-card">
      <div class="management-heading"><div><h2>${t('manage')}</h2><p>${countLabel(products.length)}</p></div>
        <button class="button primary" type="button" data-action="new">${icon('plus')}${t('addProduct')}</button>
      </div>
      ${products.length ? `<div class="table-scroll"><table><thead><tr>${['product', 'category', 'price', 'actions'].map((key) => `<th scope="col">${t(key)}</th>`).join('')}</tr></thead>
      <tbody>${products.map((item) => `<tr>
        <th scope="row"><div class="admin-product"><span class="cart-thumb">${imageOf(item)}</span><div><strong>${escape(local(item, 'name'))}</strong><span class="unit" lang="${language === 'ta' ? 'en' : 'ta'}">${escape(language === 'ta' ? item.nameEn : item.nameTa)}</span></div></div></th>
        <td>${t(item.category)}</td><td><strong>${money(item.price)}</strong>${item.mrp > item.price ? ` <del>${money(item.mrp)}</del>` : ''}</td>
        <td><div class="row-actions">
          <button type="button" class="icon-button" data-action="edit" data-id="${item.id}" aria-label="${escape(`${t('edit')} · ${local(item, 'name')}`)}">${icon('edit')}</button>
          <button type="button" class="icon-button danger-icon" data-action="delete" data-id="${item.id}" aria-label="${escape(`${t('delete')} · ${local(item, 'name')}`)}">${icon('trash')}</button>
        </div></td>
      </tr>`).join('')}</tbody></table></div>` : `<p class="empty-state">${t('nothing')}</p>`}
    </section>`;
  }

  function orderList() {
    const formatDate = new Intl.DateTimeFormat(language === 'ta' ? 'ta-IN' : 'en-IN', { dateStyle: 'medium', timeStyle: 'short' });
    return `<section class="management-card">
      <div class="management-heading"><h2>${t('orders')}</h2></div>
      ${orders.length ? `<div class="order-list">${orders.map((order) => `<details class="order-entry">
        <summary><span><strong>${escape(order.id)}</strong><small>${formatDate.format(order.created)}</small></span><span>${money(order.subtotal + order.delivery)}</span><span class="order-status ${order.status}">${t(order.status)}</span></summary>
        <div class="order-info"><div><strong>${escape(order.name)}</strong><p>${escape(order.phone)}</p><p class="order-address">${escape(order.address)} · ${escape(order.postalCode)}</p></div>
        <ul>${order.items.map((item) => `<li>${item.quantity} × ${escape(local(item, 'name'))} · ${escape(local(item, 'unit'))}</li>`).join('')}</ul>
        <button type="button" class="button secondary" data-action="order-status" data-id="${order.id}" data-status="${order.status === 'pending' ? 'completed' : 'pending'}">${t(order.status === 'pending' ? 'markComplete' : 'reopen')}</button></div>
      </details>`).join('')}</div>` : `<p class="empty-state">${t('noOrders')}</p>`}
    </section>`;
  }

  async function refresh() {
    pageError = undefined;
    try {
      if (tab === 'orders') {
        orders = await api('/api/admin/orders');
      } else {
        ({ products, categories } = await api('/api/catalog'));
      }
    } catch (error) {
      if (error.message === 'signInRequired') authenticated = false;
      pageError = error.message;
    }
    render();
  }

  function textField(item, key, limit, multiline = false) {
    const lang = key.endsWith('Ta') ? 'ta' : 'en';
    const control = multiline ?
      `<textarea name="${key}" lang="${lang}" rows="2" maxlength="${limit}">${escape(item?.[multiline])}</textarea>` :
      `<input name="${key}" lang="${lang}" required maxlength="${limit}" value="${escape(item?.[key])}">`;
    return `<label>${t(key)} ${multiline ? `<small>(${t('optional')})</small>` : ''}${control}</label>`;
  }

  function updatePreview(url) {
    const preview = panel.querySelector('.photo-preview');
    preview.innerHTML = imageOf({ image: url }, false);
    panel.querySelector('[data-action=photo-remove]').hidden = !url;
    panel.querySelector('.upload-button span').textContent = t(url ? 'changePhoto' : 'attach');
  }

  function editProduct(item) {
    const id = item?.id || '';
    photo = undefined;
    openPanel(t(item ? 'editProduct' : 'addProduct'), `<form id="product-form" class="panel-body admin-form" data-id="${id}">
      <div class="form-row">${textField(item, 'nameEn', 120)}${textField(item, 'nameTa', 120)}</div>
      <div class="form-row">${textField(item, 'unitEn', 40)}${textField(item, 'unitTa', 40)}</div>
      <div class="form-row">
        <label>${t('sellingPrice')}<input type="number" name="price" min="0.01" max="1000000" step="0.01" required value="${item ? item.price / 100 : ''}"></label>
        <label>${t('mrp')} <small>(${t('optional')})</small><input type="number" name="mrp" min="0.01" max="1000000" step="0.01" value="${item?.mrp ? item.mrp / 100 : ''}"></label>
      </div>
      <label>${t('category')}<select name="category">${categories.map((key) => `<option value="${key}" ${key === item?.category ? 'selected' : ''}>${t(key)}</option>`).join('')}</select></label>
      <div class="form-row">${textField(item, 'descEn', 700, 'descriptionEn')}${textField(item, 'descTa', 700, 'descriptionTa')}</div>
      <div class="photo-field">
        <span class="photo-preview">${imageOf(item || {}, false)}</span>
        <div><strong>${t('photo')}</strong><p>${t('photoHint')}</p><div class="row-actions">
          <label class="button secondary upload-button">${icon('image')}<span>${t(item?.image ? 'changePhoto' : 'attach')}</span><input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label>
          <button type="button" class="text-button" data-action="photo-remove" ${item?.image ? '' : 'hidden'}>${t('removePhoto')}</button>
        </div></div>
      </div>
      <p class="form-error" role="alert" data-form-error></p>
      <div class="form-actions"><button type="button" class="button secondary" data-action="close">${t('cancel')}</button><button type="submit" class="button primary">${icon('check')}${t('save')}</button></div>
    </form>`, 'editor');
  }

  function deleteProduct(item) {
    openPanel(t('delete'), `<form id="delete-form" class="panel-body" data-id="${item.id}">
      <p>${escape(t('deleteAsk', { name: local(item, 'name') }))}</p>
      <p class="form-error" role="alert" data-form-error></p>
      <div class="form-actions"><button type="button" class="button secondary" data-action="close" autofocus>${t('cancel')}</button><button type="submit" class="button danger">${icon('trash')}${t('delete')}</button></div>
    </form>`);
  }

  document.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    if (panel.contains(button) && panel.querySelector('[type=submit]:disabled')) return;
    const { action, id, status } = button.dataset;
    const product = products.find((item) => item.id === id);
    try {
      switch (action) {
        case 'language': toggleLanguage(); render(); focusAction(button); break;
        case 'close': closePanel(); break;
        case 'new': editProduct(); break;
        case 'edit': if (product) editProduct(product); break;
        case 'delete': if (product) deleteProduct(product); break;
        case 'photo-remove':
          photo = null;
          panel.querySelector('[name=photo]').value = '';
          updatePreview();
          formError(panel.querySelector('form'));
          break;
        case 'refresh': await refresh(); break;
        case 'tab': tab = id; await refresh(); focusAction(button); break;
        case 'logout':
          await api('/api/admin/logout', 'POST');
          authenticated = false;
          tab = 'products';
          orders = [];
          render();
          break;
        case 'order-status':
          button.disabled = true;
          await api(`/api/admin/orders/${id}`, 'PATCH', { status });
          await refresh();
          toast('updated');
          break;
      }
    } catch (error) {
      handleSession(error);
      toast(error.message, true);
      button.disabled = false;
    }
  });

  function handleSession(error) {
    if (error.message !== 'signInRequired') return;
    authenticated = false;
    pageError = error.message;
    closePanel();
    render();
  }

  function releasePreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = undefined;
  }
  panel.addEventListener('close', releasePreview);
  document.addEventListener('change', (event) => {
    const input = event.target;
    if (input.name !== 'photo' || !input.files?.length) return;
    const file = input.files[0];
    formError(input.form);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 4 * 1024 * 1024) {
      input.value = '';
      formError(input.form, file.size > 4 * 1024 * 1024 ? 'fileTooLarge' : 'invalidImage');
      return;
    }
    releasePreview();
    photo = file;
    previewUrl = URL.createObjectURL(file);
    updatePreview(previewUrl);
  });

  function readPhoto(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('invalidImage'));
      reader.readAsDataURL(file);
    });
  }

  document.addEventListener('submit', async (event) => {
    const form = event.target;
    if (!['login-form', 'product-form', 'delete-form'].includes(form.id)) return;
    event.preventDefault();
    if (form.querySelector('[type=submit]').disabled) return;
    busy(form, true);
    formError(form);
    try {
      const id = form.dataset.id;
      if (form.id === 'login-form') {
        await api('/api/admin/login', 'POST', Object.fromEntries(new FormData(form)));
        authenticated = true;
        await refresh();
      } else if (form.id === 'product-form') {
        const { photo: _file, descEn, descTa, ...data } = Object.fromEntries(new FormData(form));
        data.descriptionEn = descEn;
        data.descriptionTa = descTa;
        data.price = Math.round(Number(data.price) * 100);
        data.mrp = data.mrp === '' ? null : Math.round(Number(data.mrp) * 100);
        if (photo !== undefined) data.image = photo === null ? null : await readPhoto(photo);
        await api(id ? `/api/admin/products/${id}` : '/api/admin/products', id ? 'PUT' : 'POST', data);
        if (panel.contains(form)) closePanel();
        await refresh();
        toast('saved');
      } else {
        await api(`/api/admin/products/${id}`, 'DELETE');
        if (panel.contains(form)) closePanel();
        await refresh();
        toast('deleted');
      }
    } catch (error) {
      handleSession(error);
      formError(form, error.message);
    } finally {
      busy(form, false);
    }
  });

  render();
  api('/api/admin/session').then((session) => {
    authenticated = session.authenticated;
    loading = false;
    if (authenticated) return refresh();
    render();
  }).catch((error) => {
    pageError = error.message;
    loading = false;
    render();
  });
}
