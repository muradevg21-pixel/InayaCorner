'use strict';
/** Renders every dashboard page (owner, seller, customer) in both languages and checks for errors. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'inayacorner-pages-'));
process.env.DATA_DIR = TMP;
process.env.UPLOAD_DIR = path.join(TMP, 'uploads');
process.env.OWNER_PASSWORD = 'Owner#Test2026!';
process.env.PAYMENT_DEMO_MODE = 'true';

const seed = require('../src/db/seed');
const { createApp } = require('../src/app');
const db = require('../src/db');

let server;
let BASE;

async function session(identifier, password) {
  const jar = {};
  const store = (r) => { for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); } };
  const cookie = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  let r = await fetch(BASE + '/login');
  store(r);
  const csrf = (await r.text()).match(/name="_csrf" value="([^"]+)"/)[1];
  r = await fetch(BASE + '/login', { method: 'POST', redirect: 'manual', headers: { cookie: cookie(), origin: BASE, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: csrf, identifier, password }) });
  store(r);
  assert.equal(r.status, 302, 'login ' + identifier);
  return async (p, lang) => {
    const res = await fetch(BASE + p, { redirect: 'manual', headers: { cookie: cookie() + `; ic_lang=${lang}` } });
    return { status: res.status, body: await res.text() };
  };
}

async function crawl(get, urls) {
  for (const u of urls) {
    for (const lang of ['bn', 'en']) {
      const r = await get(u, lang);
      assert.equal(r.status, 200, `${u} [${lang}] -> ${r.status}`);
      assert.doesNotMatch(r.body, /error-debug|ReferenceError|TypeError/, `${u} [${lang}] rendered an error`);
    }
  }
}

before(async () => {
  await seed.run({ demo: true });
  const app = createApp();
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  BASE = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  db.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('every owner/admin page renders', async () => {
  const get = await session('ummesalmalima4@gmail.com', 'Owner#Test2026!');
  const id = (sql) => db.value(sql);
  await crawl(get, [
    '/admin', '/admin/profile', '/admin/orders', '/admin/orders?status=pending', `/admin/orders/${id('SELECT id FROM orders LIMIT 1')}`,
    `/admin/orders/${id('SELECT id FROM orders LIMIT 1')}/invoice`, '/admin/reports', '/admin/products', '/admin/products?status=pending',
    '/admin/products/new', `/admin/products/${id('SELECT id FROM products WHERE has_variants = 1 LIMIT 1')}/edit`,
    `/admin/products/${id('SELECT id FROM products WHERE has_variants = 0 LIMIT 1')}/edit`, '/admin/stock', '/admin/stock?low=1',
    '/admin/categories', '/admin/categories/new', `/admin/categories/${id('SELECT id FROM categories LIMIT 1')}/edit`,
    '/admin/sellers', '/admin/sellers/new', `/admin/sellers/${id("SELECT id FROM users WHERE role = 'seller' LIMIT 1")}/edit`,
    '/admin/customers', `/admin/customers/${id("SELECT id FROM users WHERE role = 'customer' LIMIT 1")}`,
    '/admin/admins', '/admin/admins/new', `/admin/admins/${id("SELECT id FROM users WHERE role = 'admin' LIMIT 1")}/edit`,
    '/admin/banners', '/admin/banners/new', `/admin/banners/${id('SELECT id FROM banners LIMIT 1')}/edit`,
    '/admin/coupons', '/admin/coupons/new', `/admin/coupons/${id('SELECT id FROM coupons LIMIT 1')}/edit`,
    '/admin/flash-sales', '/admin/flash-sales/new', `/admin/flash-sales/${id('SELECT id FROM flash_sales LIMIT 1')}/edit`,
    '/admin/newsletter', '/admin/reviews', '/admin/reviews?status=approved', '/admin/pages', '/admin/pages/new',
    `/admin/pages/${id('SELECT id FROM pages LIMIT 1')}/edit`, '/admin/content', '/admin/messages', '/admin/settings', '/admin/audit',
  ]);
  const csv = await get('/admin/orders/export.csv', 'en');
  assert.equal(csv.status, 200);
  assert.match(csv.body, /order_number,created_at/);
});

test('every seller page renders', async () => {
  const get = await session('rupkotha@inayacorner.test', 'DemoSeller@2026');
  const sid = db.value("SELECT id FROM users WHERE email = 'rupkotha@inayacorner.test'");
  const order = db.value('SELECT o.order_number FROM orders o JOIN order_items oi ON oi.order_id = o.id WHERE oi.seller_id = ? LIMIT 1', sid);
  const urls = ['/seller', '/seller/products', '/seller/products/new', `/seller/products/${db.value('SELECT id FROM products WHERE seller_id = ? LIMIT 1', sid)}/edit`, '/seller/orders', '/seller/profile'];
  if (order) urls.push(`/seller/orders/${order}`);
  await crawl(get, urls);
});

test('every customer page renders', async () => {
  const get = await session('01700000001', 'DemoCustomer@2026');
  const uid = db.value("SELECT id FROM users WHERE phone = '01700000001'");
  const order = db.value('SELECT order_number FROM orders WHERE user_id = ? LIMIT 1', uid);
  db.run('INSERT OR IGNORE INTO wishlist (user_id, product_id) VALUES (?, (SELECT id FROM products LIMIT 1))', uid);
  await crawl(get, [
    '/account', '/account/orders', '/account/orders?status=delivered', '/account/wishlist', '/account/points', '/account/addresses',
    '/account/addresses/new', `/account/addresses/${db.value('SELECT id FROM addresses WHERE user_id = ?', uid)}/edit`,
    '/account/profile', '/account/password', `/orders/${order}`, `/track?order=${order}`, '/cart', '/p/jamdani-silk-saree',
  ]);
});
