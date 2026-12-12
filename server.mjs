import { createServer } from 'node:http';
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { categories, deliveryFee, freeDeliveryThreshold, seedProducts } from './catalog.mjs';
import { customerRoutes } from './customer-auth.mjs';
import { openDatabase } from './database.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const publicRoot = resolve(root, 'public');
if (process.env.RENDER === 'true' && !process.env.DATABASE_URL) {
  throw new Error('A Render deployment requires DATABASE_URL so store data persists across restarts.');
}
const db = await openDatabase(process.env.STORE_DB || resolve(root, 'data', 'store.sqlite'));
const schema = db.postgres ? 'gajalakshmi_store.' : '';
const settings = `${schema}settings`;
const productsTable = `${schema}products`;
const sessions = `${schema}sessions`;
const ordersTable = `${schema}orders`;
const blobType = db.postgres ? 'BYTEA' : 'BLOB';
const displayOrder = db.postgres ? 'listing_order' : 'rowid';
const adminPassword = process.env.STORE_ADMIN_PASSWORD;
if (adminPassword && (adminPassword.length < 12 || adminPassword.length > 256)) {
  throw new Error('STORE_ADMIN_PASSWORD must be 12–256 characters.');
}

const getSetting = (tx, key) => tx.one(`SELECT value FROM ${settings} WHERE key = ?`, key);
const setSetting = (tx, key, value) => tx.run(`INSERT INTO ${settings} (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, key, value);

async function repairSeedTamil(tx) {
  // An earlier release saved the sample catalog's UTF-8 text as Windows-1252.
  const windows1252 = new TextDecoder('windows-1252');
  const legacy = (value) => windows1252.decode(Buffer.from(value, 'utf8'));
  const repairs = new Map(seedProducts.map(({ id, nameTa, unitTa }) => [
    id, { nameTa, unitTa, oldNameTa: legacy(nameTa), oldUnitTa: legacy(unitTa) }
  ]));
  for (const [id, value] of repairs) {
    await tx.run(`UPDATE ${productsTable} SET "nameTa" = ? WHERE id = ? AND "nameTa" = ?`, value.nameTa, id, value.oldNameTa);
    await tx.run(`UPDATE ${productsTable} SET "unitTa" = ? WHERE id = ? AND "unitTa" = ?`, value.unitTa, id, value.oldUnitTa);
  }

  const affectedOrders = await tx.all(`SELECT id, items FROM ${ordersTable} WHERE items LIKE ?`, '%\u00e0\u00ae%');
  for (const order of affectedOrders) {
    const items = JSON.parse(order.items);
    let changed = false;
    for (const item of items) {
      const repair = repairs.get(item.id);
      if (!repair) continue;
      if (item.nameTa === repair.oldNameTa) {
        item.nameTa = repair.nameTa;
        changed = true;
      }
      if (item.unitTa === repair.oldUnitTa) {
        item.unitTa = repair.unitTa;
        changed = true;
      }
    }
    if (changed) await tx.run(`UPDATE ${ordersTable} SET items = ? WHERE id = ?`, JSON.stringify(items), order.id);
  }
}

async function setAdminPassword(tx, password) {
  const salt = randomBytes(16).toString('hex');
  await setSetting(tx, 'admin', `${salt}:${scryptSync(password, salt, 64).toString('hex')}`);
  await tx.exec(`DELETE FROM ${sessions}`);
}

await db.transaction(async (tx) => {
  if (db.postgres) {
    await tx.exec('SELECT pg_advisory_xact_lock(2028121201)');
    await tx.exec('CREATE SCHEMA IF NOT EXISTS gajalakshmi_store');
  }
  await tx.exec(`
    CREATE TABLE IF NOT EXISTS ${settings} (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ${productsTable} (
      id TEXT PRIMARY KEY, category TEXT NOT NULL, "nameEn" TEXT NOT NULL, "nameTa" TEXT NOT NULL,
      "unitEn" TEXT NOT NULL, "unitTa" TEXT NOT NULL, "descriptionEn" TEXT NOT NULL DEFAULT '',
      "descriptionTa" TEXT NOT NULL DEFAULT '', price INTEGER NOT NULL CHECK(price > 0),
      mrp INTEGER CHECK(mrp >= price), image TEXT, "imageType" TEXT, "imageContents" ${blobType}
      ${db.postgres ? ', listing_order BIGSERIAL NOT NULL' : ''}
    );
    CREATE TABLE IF NOT EXISTS ${sessions} (token TEXT PRIMARY KEY, expires BIGINT NOT NULL);
    CREATE TABLE IF NOT EXISTS ${ordersTable} (
      id TEXT PRIMARY KEY, "requestId" TEXT NOT NULL UNIQUE, created BIGINT NOT NULL,
      name TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL, "postalCode" TEXT NOT NULL,
      items TEXT NOT NULL, subtotal BIGINT NOT NULL, delivery INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'completed'))
    );
  `);
  if (!await getSetting(tx, 'catalogTamilUtf8')) {
    if (await getSetting(tx, 'seeded')) {
      await repairSeedTamil(tx);
    } else {
      for (const item of seedProducts) {
        await tx.run(`INSERT INTO ${productsTable} (id, category, "nameEn", "nameTa", "unitEn", "unitTa", price, mrp, image) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          item.id, item.category, item.nameEn, item.nameTa, item.unitEn, item.unitTa, item.price, item.mrp, item.image);
      }
      await setSetting(tx, 'seeded', 'yes');
    }
    await setSetting(tx, 'catalogTamilUtf8', 'yes');
  }
  if (adminPassword && !await getSetting(tx, 'admin')) await setAdminPassword(tx, adminPassword);
});

const adminCommand = process.argv[2];
if (['--create-admin', '--reset-admin'].includes(adminCommand)) {
  const created = await db.transaction(async (tx) => {
    if (db.postgres) await tx.exec('SELECT pg_advisory_xact_lock(2028121201)');
    if (adminCommand === '--create-admin' && await getSetting(tx, 'admin')) return false;
    const password = randomBytes(18).toString('base64url');
    await setAdminPassword(tx, password);
    return password;
  });
  if (created) console.log(`Admin username: admin\nAdmin password: ${created}\nSave this password in your password manager.`);
  else console.log('The admin account already exists. Use npm run admin:reset to generate a new password.');
  await db.close();
  process.exit(created ? 0 : 1);
}

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
const { CODESPACES, CODESPACE_NAME, GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN } = process.env;
const codespaceOrigin = CODESPACES === 'true' && CODESPACE_NAME && GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN
  ? `https://${CODESPACE_NAME}-${port}.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}`
  : null;
const sessionAge = 8 * 60 * 60;
const secureCookie = process.env.STORE_SECURE_COOKIE === '1';
const cookieAttrs = `Path=/; HttpOnly; SameSite=Strict${secureCookie ? '; Secure' : ''}`;
const customerApi = customerRoutes({ json, readJson, cookieAttrs });
const maxImageSize = 4 * 1024 * 1024;
const productFields = 'id, category, "nameEn", "nameTa", "unitEn", "unitTa", "descriptionEn", "descriptionTa", price, mrp, image';
const productById = `SELECT ${productFields} FROM ${productsTable} WHERE id = ?`;
const orderByRequest = `SELECT id, subtotal, delivery FROM ${ordersTable} WHERE "requestId" = ?`;
const failures = new Map();
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml' };

function problem(status, code) {
  throw Object.assign(new Error(code), { status, code });
}

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

async function readJson(req, limit = 64 * 1024) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') problem(415, 'invalidRequest');
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) {
      req.resume();
      problem(413, 'fileTooLarge');
    }
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { problem(400, 'invalidRequest'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) problem(400, 'invalidRequest');
  return body;
}

function sessionToken(req) {
  const token = req.headers.cookie?.match(/(?:^|;\s*)gs_admin=([a-f0-9]{64})(?:;|$)/)?.[1];
  return token ? createHash('sha256').update(token).digest('hex') : null;
}

async function signedIn(req) {
  const token = sessionToken(req);
  return Boolean(token && await db.one(`SELECT 1 FROM ${sessions} WHERE token = ? AND expires > ?`, token, Date.now()));
}

async function login(req, res) {
  const { username, password } = await readJson(req);
  const client = req.socket.remoteAddress;
  const now = Date.now();
  for (const [ip, attempts] of failures) if (attempts.until <= now) failures.delete(ip);
  const attempts = failures.get(client) || { count: 0, until: now + 10 * 60 * 1000 };
  if (attempts.count >= 8) problem(429, 'tooManyAttempts');
  failures.set(client, { ...attempts, count: attempts.count + 1 });
  const stored = await getSetting(db, 'admin');
  if (!stored) problem(503, 'adminSetup');
  if (username !== 'admin' || typeof password !== 'string' || password.length > 256 || !password) {
    problem(401, 'badCredentials');
  }
  const [salt, expected] = stored.value.split(':');
  if (!timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(expected, 'hex'))) {
    problem(401, 'badCredentials');
  }
  failures.delete(client);
  const token = randomBytes(32).toString('hex');
  await db.transaction(async (tx) => {
    if (db.postgres) await tx.exec('SELECT pg_advisory_xact_lock(2028121201)');
    const current = await getSetting(tx, 'admin');
    if (current?.value !== stored.value) problem(401, 'badCredentials');
    await tx.run(`DELETE FROM ${sessions} WHERE expires <= ? OR token = ?`, now, sessionToken(req));
    await tx.run(`INSERT INTO ${sessions} (token, expires) VALUES (?, ?)`, createHash('sha256').update(token).digest('hex'), now + sessionAge * 1000);
  });
  res.setHeader('Set-Cookie', `gs_admin=${token}; Max-Age=${sessionAge}; ${cookieAttrs}`);
  return json(res, 200, { authenticated: true });
}

function field(data, key, max, required = true) {
  if (typeof data[key] !== 'string') problem(400, 'invalidFields');
  const value = data[key].trim().normalize('NFC');
  if ((required && !value) || value.length > max) problem(400, 'invalidFields');
  return value;
}

function imageUpload(upload, id) {
  const match = typeof upload === 'string' && upload.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match) problem(400, 'invalidImage');
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > maxImageSize) problem(413, 'fileTooLarge');
  const type = match[1];
  const valid = {
    'image/png': buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
    'image/jpeg': buffer.subarray(0, 3).toString('hex') === 'ffd8ff',
    'image/webp': buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP'
  };
  if (!valid[type]) problem(400, 'invalidImage');
  return { url: `/api/images/${id}/${randomUUID()}`, type, buffer };
}

function saveProduct(input, id) {
  const nameEn = field(input, 'nameEn', 120);
  const nameTa = field(input, 'nameTa', 120);
  const unitEn = field(input, 'unitEn', 40);
  const unitTa = field(input, 'unitTa', 40);
  const descriptionEn = field(input, 'descriptionEn', 700, false);
  const descriptionTa = field(input, 'descriptionTa', 700, false);
  const { category, price, mrp } = input;
  if (!categories.includes(category) || !Number.isInteger(price) || price < 1 || price > 100000000) problem(400, 'invalidFields');
  if (mrp !== null && (!Number.isInteger(mrp) || mrp < price || mrp > 100000000)) problem(400, 'invalidMrp');
  if (input.image !== undefined && input.image !== null && typeof input.image !== 'string') problem(400, 'invalidImage');
  const productId = id || randomUUID();
  const upload = typeof input.image === 'string' ? imageUpload(input.image, productId) : null;
  return db.transaction(async (tx) => {
    if (id) {
      const result = await tx.run(`UPDATE ${productsTable} SET category = ?, "nameEn" = ?, "nameTa" = ?, "unitEn" = ?, "unitTa" = ?,
        "descriptionEn" = ?, "descriptionTa" = ?, price = ?, mrp = ? WHERE id = ?`,
        category, nameEn, nameTa, unitEn, unitTa, descriptionEn, descriptionTa, price, mrp, id);
      if (!result.changes) problem(404, 'productMissing');
    } else {
      await tx.run(`INSERT INTO ${productsTable} (id, category, "nameEn", "nameTa", "unitEn", "unitTa", "descriptionEn", "descriptionTa", price, mrp)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        productId, category, nameEn, nameTa, unitEn, unitTa, descriptionEn, descriptionTa, price, mrp);
    }
    if (input.image !== undefined) {
      await tx.run(`UPDATE ${productsTable} SET image = ?, "imageType" = ?, "imageContents" = ? WHERE id = ?`,
        upload?.url ?? null, upload?.type ?? null, upload?.buffer ?? null, productId);
    }
    return tx.one(productById, productId);
  });
}

function orderSummary(order) {
  return { id: order.id, subtotal: order.subtotal, delivery: order.delivery, total: order.subtotal + order.delivery };
}

function placeOrder(input) {
  const requestId = field(input, 'requestId', 40);
  const name = field(input, 'name', 100);
  const phone = field(input, 'phone', 20);
  const address = field(input, 'address', 500);
  const postalCode = field(input, 'postalCode', 6);
  if (!/^[0-9a-f-]{36}$/.test(requestId) || !/^\d{6}$/.test(postalCode) || !/^(?:\+91[ -]?)?[6-9]\d{9}$/.test(phone)) problem(400, 'invalidAddress');
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 100) problem(400, 'emptyCart');
  return db.transaction(async (tx) => {
    const previous = await tx.one(orderByRequest, requestId);
    if (previous) return orderSummary(previous);
    const ids = new Set();
    const items = [];
    for (const line of input.items) {
      if (!line || typeof line.id !== 'string' || ids.has(line.id) || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 99) problem(400, 'invalidRequest');
      ids.add(line.id);
      const product = await tx.one(db.postgres ? `${productById} FOR SHARE` : productById, line.id);
      if (!product || product.price !== line.price) problem(409, 'cartChanged');
      const { id, nameEn, nameTa, unitEn, unitTa, price } = product;
      items.push({ id, nameEn, nameTa, unitEn, unitTa, price, quantity: line.quantity });
    }
    const subtotal = items.reduce((total, line) => total + line.price * line.quantity, 0);
    const delivery = subtotal >= freeDeliveryThreshold ? 0 : deliveryFee;
    const id = `GS-${randomBytes(8).toString('hex').toUpperCase()}`;
    const insert = await tx.run(`INSERT INTO ${ordersTable} (id, "requestId", created, name, phone, address, "postalCode", items, subtotal, delivery)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT ("requestId") DO NOTHING`,
      id, requestId, Date.now(), name, phone, address, postalCode, JSON.stringify(items), subtotal, delivery);
    const order = insert.changes ? { id, subtotal, delivery } : await tx.one(orderByRequest, requestId);
    return orderSummary(order);
  });
}

async function api(req, res, pathname) {
  const method = req.method;
  if (!['GET', 'HEAD'].includes(method)) {
    const origin = req.headers.origin;
    if (req.headers['sec-fetch-site'] === 'cross-site') problem(403, 'invalidRequest');
    if (origin) {
      let actual;
      try { actual = new URL(origin); }
      catch { problem(403, 'invalidRequest'); }
      if (!['http:', 'https:'].includes(actual.protocol) || (actual.host !== req.headers.host && actual.origin !== codespaceOrigin)) {
        problem(403, 'invalidRequest');
      }
    }
  }
  if (pathname.startsWith('/api/customer/')) return customerApi(req, res, pathname);
  if (method === 'GET' && pathname === '/api/catalog') {
    const products = await db.all(`SELECT ${productFields} FROM ${productsTable} ORDER BY ${displayOrder}`);
    return json(res, 200, { products, categories, freeDeliveryThreshold, deliveryFee });
  }
  if (method === 'POST' && pathname === '/api/orders') return json(res, 201, await placeOrder(await readJson(req)));
  if (method === 'GET' && pathname.startsWith('/api/images/')) {
    const image = await db.one(`SELECT "imageType", "imageContents" FROM ${productsTable} WHERE image = ? AND "imageContents" IS NOT NULL`, pathname);
    if (!image) problem(404, 'productMissing');
    res.writeHead(200, { 'Content-Type': image.imageType, 'Cache-Control': 'public, max-age=86400', 'Content-Length': image.imageContents.byteLength });
    return res.end(image.imageContents);
  }
  if (method === 'GET' && pathname === '/api/admin/session') return json(res, 200, { authenticated: await signedIn(req) });
  if (method === 'POST' && pathname === '/api/admin/login') return login(req, res);
  if (!pathname.startsWith('/api/admin/')) problem(404, 'invalidRequest');
  if (!await signedIn(req)) problem(401, 'signInRequired');
  if (method === 'POST' && pathname === '/api/admin/logout') {
    await db.run(`DELETE FROM ${sessions} WHERE token = ?`, sessionToken(req));
    res.setHeader('Set-Cookie', `gs_admin=; Max-Age=0; ${cookieAttrs}`);
    return json(res, 200, { authenticated: false });
  }
  const productMatch = pathname.match(/^\/api\/admin\/products\/([a-z0-9-]{1,40})$/);
  if ((method === 'POST' && pathname === '/api/admin/products') || (method === 'PUT' && productMatch)) {
    const input = await readJson(req, maxImageSize * 1.4);
    if (!await signedIn(req)) problem(401, 'signInRequired');
    return json(res, method === 'POST' ? 201 : 200, await saveProduct(input, productMatch?.[1]));
  }
  if (method === 'DELETE' && productMatch) {
    const result = await db.run(`DELETE FROM ${productsTable} WHERE id = ?`, productMatch[1]);
    if (!result.changes) problem(404, 'productMissing');
    return json(res, 200, { deleted: true });
  }
  if (method === 'GET' && pathname === '/api/admin/orders') {
    const orders = await db.all(`SELECT id, created, name, phone, address, "postalCode", items, subtotal, delivery, status FROM ${ordersTable} ORDER BY created DESC`);
    return json(res, 200, orders.map((order) => ({ ...order, items: JSON.parse(order.items) })));
  }
  const orderMatch = pathname.match(/^\/api\/admin\/orders\/(GS-[A-F0-9]{16})$/);
  if (method === 'PATCH' && orderMatch) {
    const { status } = await readJson(req);
    if (!['pending', 'completed'].includes(status)) problem(400, 'invalidFields');
    const result = await db.run(`UPDATE ${ordersTable} SET status = ? WHERE id = ?`, status, orderMatch[1]);
    if (!result.changes) problem(404, 'orderMissing');
    return json(res, 200, { status });
  }
  problem(404, 'invalidRequest');
}

async function staticFile(req, res, path) {
  if (req.method !== 'GET' && req.method !== 'HEAD') problem(405, 'invalidRequest');
  const appRoutes = ['/', '/admin', '/admin/', '/account', '/account/', '/account/setup', '/account/setup/'];
  const pathname = appRoutes.includes(path) ? '/index.html' : path;
  const filePath = resolve(publicRoot, `.${pathname}`);
  const type = types[extname(filePath)];
  if (!type || !filePath.startsWith(`${publicRoot}${sep}`)) problem(404, 'invalidRequest');
  let content;
  try { content = await readFile(filePath); }
  catch (error) {
    if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)) problem(404, 'invalidRequest');
    throw error;
  }
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=3600' : 'no-cache', 'Content-Length': content.length });
  res.end(req.method === 'HEAD' ? undefined : content);
}

const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (path.startsWith('/api/')) await api(req, res, path);
    else await staticFile(req, res, path);
  } catch (error) {
    if (res.headersSent) return res.end();
    if (!error.status && !(error instanceof URIError)) console.error(error);
    const status = error.status || (error instanceof URIError ? 400 : 500);
    json(res, status, { error: status === 500 ? 'serverError' : error.status ? error.code : 'invalidRequest' });
  }
});

server.listen(port, host, () => console.log(`Gajalakshmi Stores is ready at http://${host}:${server.address().port}`));
