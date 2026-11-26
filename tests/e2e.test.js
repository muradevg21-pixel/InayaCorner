'use strict';
/**
 * End-to-end tests: boots the real app on a throw-away database and drives it over HTTP.
 * Run with: npm test
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'inayacorner-test-'));
process.env.DATA_DIR = TMP;
process.env.UPLOAD_DIR = path.join(TMP, 'uploads');
process.env.OWNER_PASSWORD = 'Owner#Test2026!';
process.env.PAYMENT_DEMO_MODE = 'true';
delete process.env.BKASH_APP_KEY;
delete process.env.SSLCZ_STORE_ID;
delete process.env.SMTP_HOST;

const seed = require('../src/db/seed');
const { createApp } = require('../src/app');
const db = require('../src/db');

let server;
let BASE;

class Client {
  constructor() { this.jar = {}; this.csrf = ''; }
  store(res) {
    for (const c of res.headers.getSetCookie()) {
      const [kv] = c.split(';');
      const i = kv.indexOf('=');
      const k = kv.slice(0, i);
      const v = kv.slice(i + 1);
      if (!v || /expires=thu, 01 jan 1970/i.test(c)) delete this.jar[k];
      else this.jar[k] = v;
    }
  }
  cookie() { return Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; '); }
  async get(p, headers = {}) {
    const r = await fetch(BASE + p, { redirect: 'manual', headers: { cookie: this.cookie(), ...headers } });
    this.store(r);
    r.body_ = await r.text();
    const m = r.body_.match(/name="_csrf" value="([^"]+)"/) || r.body_.match(/"csrf":"([^"]+)"/);
    if (m) this.csrf = m[1];
    return r;
  }
  async post(p, data = {}, { json = false, origin = BASE, csrf = true } = {}) {
    const body = new URLSearchParams(csrf ? { _csrf: this.csrf, ...data } : data);
    const headers = { cookie: this.cookie(), 'content-type': 'application/x-www-form-urlencoded' };
    if (origin) headers.origin = origin;
    if (json) headers.accept = 'application/json';
    const r = await fetch(BASE + p, { method: 'POST', redirect: 'manual', headers, body });
    this.store(r);
    r.body_ = await r.text();
    if (json) { try { r.json_ = JSON.parse(r.body_); } catch (_) { r.json_ = null; } }
    return r;
  }
  async postForm(p, form) {
    form.set('_csrf', this.csrf);
    const r = await fetch(BASE + p, { method: 'POST', redirect: 'manual', headers: { cookie: this.cookie(), origin: BASE }, body: form });
    this.store(r);
    r.body_ = await r.text();
    return r;
  }
  async login(identifier, password) {
    await this.get('/login');
    return this.post('/login', { identifier, password });
  }
}

const productBySlug = (slug) => db.get('SELECT * FROM products WHERE slug = ?', slug);
const simpleProduct = () => db.get("SELECT * FROM products WHERE has_variants = 0 AND status = 'active' AND stock >= 5 ORDER BY id LIMIT 1");
const orderByNumber = (n) => db.get('SELECT * FROM orders WHERE order_number = ?', n);
const lastOrder = () => db.get('SELECT * FROM orders ORDER BY id DESC LIMIT 1');
const guestForm = (extra = {}) => ({
  name: 'Test Buyer', phone: '01811111111', district: 'Cumilla', area: 'Kotwali', address: 'House 1, Road 2, Kandirpar',
  payment_method: 'cod', terms: '1', ...extra,
});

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

/* ------------------------------------------------------------------ storefront */
test('storefront pages render in Bangla and English', async () => {
  const c = new Client();
  let r = await c.get('/');
  assert.equal(r.status, 200);
  assert.match(r.body_, /InayaCorner/);
  assert.match(r.body_, /ক্যাটাগরি অনুযায়ী কেনাকাটা/);
  r = await c.get('/lang/en?next=/');
  assert.equal(r.status, 302);
  r = await c.get('/');
  assert.match(r.body_, /Shop by category/);
  for (const p of ['/shop', '/search?q=saree', '/category/women-fashion', '/flash-sale', '/offers', '/p/jamdani-silk-saree', '/page/about-us', '/track', '/sitemap.xml', '/robots.txt']) {
    const res = await c.get(p);
    assert.equal(res.status, 200, p);
  }
  r = await c.get('/search?q=saree');
  assert.match(r.body_, /Jamdani/);
  r = await c.get('/api/search-suggest?q=sar', { accept: 'application/json' });
  assert.ok(JSON.parse(r.body_).items.length > 0);
});

test('security headers are set', async () => {
  const r = await fetch(BASE + '/');
  assert.ok(r.headers.get('content-security-policy'));
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-powered-by'), null);
});

test('state-changing requests require a CSRF token and same-origin', async () => {
  const c = new Client();
  await c.get('/');
  const p = simpleProduct();
  let r = await c.post('/cart/add', { product_id: p.id }, { csrf: false });
  assert.equal(r.status, 403);
  r = await c.post('/cart/add', { product_id: p.id }, { origin: 'https://evil.example' });
  assert.equal(r.status, 403);
  r = await c.post('/cart/add', { product_id: p.id, qty: 1 }, { json: true });
  assert.equal(r.status, 200);
  assert.equal(r.json_.ok, true);
});

/* ------------------------------------------------------------------ accounts & roles */
test('public registration always creates a customer (no seller sign-up)', async () => {
  const c = new Client();
  await c.get('/register');
  const r = await c.post('/register', { name: 'Rina Akter', phone: '01722222222', email: 'rina@example.com', password: 'Secret#123', password_confirm: 'Secret#123', role: 'seller' });
  assert.equal(r.status, 302);
  const u = db.get("SELECT * FROM users WHERE phone = '01722222222'");
  assert.equal(u.role, 'customer');
  assert.ok(u.loyalty_points > 0, 'signup bonus points');
  assert.equal((await c.get('/account')).status, 200);
  assert.equal((await c.get('/seller')).status, 403);
  assert.equal((await c.get('/admin')).status, 403);
});

test('guest checkout with Cash on Delivery, stock, tracking and privacy', async () => {
  const c = new Client();
  await c.get('/');
  const p = simpleProduct();
  await c.post('/cart/add', { product_id: p.id, qty: 2 }, { json: true });
  await c.get('/checkout');
  const r = await c.post('/checkout', guestForm());
  assert.equal(r.status, 302);
  assert.match(r.headers.get('location'), /^\/orders\/IC-\d{6}-[A-Z0-9]{4}\?placed=1$/);
  const number = r.headers.get('location').split('/')[2].split('?')[0];
  const o = orderByNumber(number);
  assert.equal(o.status, 'pending');
  assert.equal(o.payment_method, 'cod');
  assert.equal(o.shipping_fee, 60, 'Cumilla delivery charge');
  assert.equal(db.value('SELECT stock FROM products WHERE id = ?', p.id), p.stock - 2);
  assert.equal((await c.get(`/orders/${number}`)).status, 200);
  // Another visitor cannot open the order page, but can track it with order number + phone.
  const stranger = new Client();
  assert.equal((await stranger.get(`/orders/${number}`)).status, 302);
  let t = await stranger.get(`/track?order=${number}&phone=01811111111`);
  assert.match(t.body_, new RegExp(number));
  assert.match(t.body_, /class="timeline"/);
  t = await stranger.get(`/track?order=${number}&phone=01999999999`);
  assert.doesNotMatch(t.body_, /class="timeline"/);
  // Customer cancels a pending order -> stock restored.
  const cancel = await c.post(`/orders/${number}/cancel`, { reason: 'test' });
  assert.equal(cancel.status, 302);
  assert.equal(orderByNumber(number).status, 'cancelled');
  assert.equal(db.value('SELECT stock FROM products WHERE id = ?', p.id), p.stock);
});

test('cannot order more than the available stock', async () => {
  const c = new Client();
  await c.get('/');
  const p = simpleProduct();
  db.run('UPDATE products SET stock = 1 WHERE id = ?', p.id);
  const r = await c.post('/cart/add', { product_id: p.id, qty: 5 }, { json: true });
  assert.equal(r.json_.ok, true);
  await c.get('/checkout');
  await c.post('/checkout', guestForm());
  const o = lastOrder();
  const qty = db.value('SELECT quantity FROM order_items WHERE order_id = ? AND product_id = ?', o.id, p.id);
  assert.equal(qty, 1, 'quantity limited to stock');
  assert.equal(db.value('SELECT stock FROM products WHERE id = ?', p.id), 0);
  db.run('UPDATE products SET stock = ? WHERE id = ?', p.stock, p.id);
});

test('coupon is validated on the server and applied to the order', async () => {
  const c = new Client();
  await c.get('/');
  const p = productBySlug('structured-leather-handbag'); // has colour variants
  const v = db.get('SELECT id FROM product_variants WHERE product_id = ? AND stock > 0 LIMIT 1', p.id);
  await c.post('/cart/add', { product_id: p.id, variant_id: v.id, qty: 1 }, { json: true });
  await c.get('/checkout');
  const bad = await c.post('/checkout/quote', { district: 'Dhaka', coupon: 'NOPE' }, { json: true });
  assert.equal(bad.json_.coupon.ok, false);
  const good = await c.post('/checkout/quote', { district: 'Dhaka', coupon: 'welcome10' }, { json: true });
  assert.equal(good.json_.coupon.ok, true);
  const r = await c.post('/checkout', guestForm({ district: 'Dhaka', coupon: 'WELCOME10' }));
  assert.equal(r.status, 302);
  const o = lastOrder();
  assert.equal(o.coupon_code, 'WELCOME10');
  assert.ok(o.discount > 0 && o.discount <= 300);
  assert.equal(o.total, o.subtotal - o.discount + o.shipping_fee);
});

test('variant products require choosing an option', async () => {
  const c = new Client();
  await c.get('/');
  const p = productBySlug('structured-leather-handbag');
  const r = await c.post('/cart/add', { product_id: p.id, qty: 1 }, { json: true });
  assert.equal(r.json_.ok, false);
  assert.equal(r.json_.redirect, '/p/structured-leather-handbag');
});

test('demo payment is clearly test-only and confirmed only via the simulator', async () => {
  const c = new Client();
  await c.get('/');
  const p = simpleProduct();
  await c.post('/cart/add', { product_id: p.id, qty: 1 }, { json: true });
  await c.get('/checkout');
  const r = await c.post('/checkout', guestForm({ payment_method: 'bkash' }));
  assert.equal(r.status, 302);
  assert.match(r.headers.get('location'), /^\/payment\/demo\//);
  const o = lastOrder();
  assert.equal(o.payment_mode, 'demo');
  assert.equal(o.payment_status, 'unpaid');
  const page = await c.get(r.headers.get('location'));
  assert.match(page.body_, /TEST MODE|টেস্ট মোড/);
  const done = await c.post(r.headers.get('location'), { action: 'success' });
  assert.equal(done.status, 302);
  const after = orderByNumber(o.order_number);
  assert.equal(after.payment_status, 'paid');
  assert.equal(db.value('SELECT mode FROM payments WHERE order_id = ? ORDER BY id DESC', o.id), 'demo');
  // A stranger cannot use someone else's simulator link.
  const s = new Client();
  assert.equal((await s.get(r.headers.get('location'))).status, 404);
});

test('payment callbacks without provider confirmation never mark an order paid', async () => {
  const s = new Client();
  const r = await s.get('/payment/bkash/callback?paymentID=fake123&status=success');
  assert.equal(r.status, 400);
  const ssl = await s.post('/payment/ssl/success', { tran_id: 'nope', val_id: 'x', status: 'VALID' }, { csrf: false, origin: 'https://sandbox.sslcommerz.com' });
  assert.equal(ssl.status, 303);
  assert.equal(db.value("SELECT COUNT(*) FROM payments WHERE provider = 'sslcommerz'"), 0);
});

/* ------------------------------------------------------------------ sellers */
test('sellers manage only their own products and cannot reach admin', async () => {
  const c = new Client();
  const r = await c.login('rupkotha@inayacorner.test', 'DemoSeller@2026');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), '/seller');
  assert.equal((await c.get('/seller')).status, 200);
  assert.equal((await c.get('/admin')).status, 403);
  const sellerId = db.value("SELECT id FROM users WHERE email = 'rupkotha@inayacorner.test'");
  const own = db.get('SELECT * FROM products WHERE seller_id = ? AND has_variants = 0 LIMIT 1', sellerId);
  const other = db.get('SELECT * FROM products WHERE seller_id != ? LIMIT 1', sellerId);
  assert.equal((await c.get(`/seller/products/${other.id}/edit`)).status, 404);
  await c.get('/seller/products');
  const steal = await c.post(`/seller/products/${other.id}/quick`, { price: 1, stock: 0 });
  assert.equal(steal.status, 404);
  assert.notEqual(db.value('SELECT price FROM products WHERE id = ?', other.id), 1);
  const upd = await c.post(`/seller/products/${own.id}/quick`, { price: 777, stock: 9 });
  assert.equal(upd.status, 302);
  assert.equal(db.value('SELECT price FROM products WHERE id = ?', own.id), 777);
  // Seller order view never exposes the customer's phone number.
  const line = db.get('SELECT o.order_number, o.customer_phone FROM orders o JOIN order_items oi ON oi.order_id = o.id WHERE oi.seller_id = ? LIMIT 1', sellerId);
  if (line) {
    const page = await c.get(`/seller/orders/${line.order_number}`);
    assert.equal(page.status, 200);
    assert.ok(!page.body_.includes(line.customer_phone));
  }
});

test('new seller products need approval when enabled', async () => {
  const c = new Client();
  await c.login('glowgrace@inayacorner.test', 'DemoSeller@2026');
  await c.get('/seller/products/new');
  const cat = db.value("SELECT id FROM categories WHERE slug = 'makeup'");
  const form = new FormData();
  for (const [k, v] of Object.entries({ name_en: 'Test Blush', name_bn: 'টেস্ট ব্লাশ', category_id: cat, price: 450, stock: 10, publish: 'publish' })) form.set(k, String(v));
  const r = await c.postForm('/seller/products', form);
  assert.equal(r.status, 302);
  const p = db.get("SELECT * FROM products WHERE name_en = 'Test Blush'");
  assert.equal(p.status, 'pending');
  const pub = new Client();
  assert.equal((await pub.get(`/p/${p.slug}`)).status, 404, 'pending products are hidden');
});

/* ------------------------------------------------------------------ admins & owner */
test('admin permissions are enforced on the server', async () => {
  const c = new Client();
  const r = await c.login('admin@inayacorner.test', 'DemoAdmin@2026');
  assert.equal(r.headers.get('location'), '/admin');
  assert.equal((await c.get('/admin')).status, 200);
  assert.equal((await c.get('/admin/orders')).status, 200);
  assert.equal((await c.get('/admin/settings')).status, 403, 'owner only');
  assert.equal((await c.get('/admin/admins')).status, 403, 'owner only');
  assert.equal((await c.get('/admin/banners')).status, 403, 'no banners permission');
  assert.equal((await c.get('/admin/sellers')).status, 403, 'no sellers permission');
});

test('owner manages order workflow, loyalty points and admins', async () => {
  const owner = new Client();
  const r = await owner.login('ummesalmalima4@gmail.com', 'Owner#Test2026!');
  assert.equal(r.headers.get('location'), '/admin');

  // A registered customer places an order...
  const cust = new Client();
  await cust.login('01700000001', 'DemoCustomer@2026');
  db.run('DELETE FROM cart_items WHERE user_id = (SELECT id FROM users WHERE phone = ?)', '01700000001');
  const p = simpleProduct();
  await cust.get('/');
  await cust.post('/cart/add', { product_id: p.id, qty: 2 }, { json: true });
  await cust.get('/checkout');
  const addr = db.value('SELECT id FROM addresses WHERE user_id = (SELECT id FROM users WHERE phone = ?)', '01700000001');
  const placed = await cust.post('/checkout', { address_id: addr, payment_method: 'cod', terms: '1' });
  assert.equal(placed.status, 302);
  const o = lastOrder();
  const before = db.value('SELECT loyalty_points FROM users WHERE id = ?', o.user_id);

  // ...the owner moves it through the workflow.
  await owner.get(`/admin/orders/${o.id}`);
  for (const st of ['confirmed', 'shipped', 'delivered']) {
    const res = await owner.post(`/admin/orders/${o.id}/status`, { status: st });
    assert.equal(res.status, 302);
  }
  const done = db.get('SELECT * FROM orders WHERE id = ?', o.id);
  assert.equal(done.status, 'delivered');
  assert.equal(done.payment_status, 'paid', 'COD collected on delivery');
  assert.ok(done.points_earned > 0);
  assert.equal(db.value('SELECT loyalty_points FROM users WHERE id = ?', o.user_id), before + done.points_earned);
  // Delivered orders cannot go back.
  await owner.post(`/admin/orders/${o.id}/status`, { status: 'pending' });
  assert.equal(db.value('SELECT status FROM orders WHERE id = ?', o.id), 'delivered');

  // Owner creates an admin with a single permission.
  await owner.get('/admin/admins/new');
  const created = await owner.post('/admin/admins', { name: 'Order Helper', email: 'helper@example.com', password: 'Helper#Pass2026', perms: 'orders' });
  assert.equal(created.status, 302);
  const helper = new Client();
  await helper.login('helper@example.com', 'Helper#Pass2026');
  assert.equal((await helper.get('/admin/orders')).status, 200);
  assert.equal((await helper.get('/admin/products')).status, 403);
  // Owner removes access.
  const hid = db.value("SELECT id FROM users WHERE email = 'helper@example.com'");
  await owner.get('/admin/admins');
  await owner.post(`/admin/admins/${hid}/status`, { status: 'blocked' });
  assert.equal((await helper.get('/admin/orders')).status, 302, 'blocked admin is signed out');
});

test('owner creates sellers; blocked customers cannot log in', async () => {
  const owner = new Client();
  await owner.login('ummesalmalima4@gmail.com', 'Owner#Test2026!');
  await owner.get('/admin/sellers/new');
  const r = await owner.post('/admin/sellers', { shop_name: 'Nakshi Kantha House', name: 'Rahima', email: 'nakshi@example.com', phone: '01833333333', password: 'Nakshi#Pass2026', commission_rate: 12 });
  assert.equal(r.status, 302);
  assert.equal(db.value("SELECT role FROM users WHERE email = 'nakshi@example.com'"), 'seller');
  assert.ok(db.get("SELECT * FROM seller_profiles WHERE shop_slug = 'nakshi-kantha-house'"));

  const cid = db.value("SELECT id FROM users WHERE phone = '01722222222'");
  await owner.get(`/admin/customers/${cid}`);
  await owner.post(`/admin/customers/${cid}/status`, { status: 'blocked' });
  const c = new Client();
  const login = await c.login('01722222222', 'Secret#123');
  assert.equal(login.status, 401);
});

test('manual wallet payment stays pending until an admin verifies it', async () => {
  const owner = new Client();
  await owner.login('ummesalmalima4@gmail.com', 'Owner#Test2026!');
  const settingsPage = await owner.get('/admin/settings');
  assert.equal(settingsPage.status, 200);
  const form = new FormData();
  const keep = ['site_name', 'default_lang', 'shipping_local', 'shipping_dhaka', 'shipping_outside', 'free_shipping_min', 'low_stock_threshold', 'points_per_100', 'point_value', 'max_points_percent', 'signup_bonus_points'];
  const s = require('../src/lib/settings').all();
  for (const k of keep) form.set(k, s[k]);
  for (const k of ['cod_enabled', 'allow_guest_checkout', 'seller_product_approval']) form.set(k, '1');
  form.set('manual_nagad_number', '01851791733');
  const saved = await owner.postForm('/admin/settings', form);
  assert.equal(saved.status, 302);

  const c = new Client();
  await c.get('/');
  const p = simpleProduct();
  await c.post('/cart/add', { product_id: p.id, qty: 1 }, { json: true });
  await c.get('/checkout');
  const r = await c.post('/checkout', guestForm({ payment_method: 'nagad' }));
  assert.equal(r.status, 302);
  const o = lastOrder();
  assert.equal(o.payment_mode, 'manual');
  const pageUrl = `/orders/${o.order_number}`;
  await c.get(pageUrl);
  await c.post(`${pageUrl}/manual-payment`, { sender: '01811111111', trx_id: 'TRX9X8Y7Z6' });
  assert.equal(orderByNumber(o.order_number).payment_status, 'pending');
  const pay = db.get("SELECT * FROM payments WHERE order_id = ? AND provider = 'manual' ORDER BY id DESC", o.id);
  await owner.get(`/admin/orders/${o.id}`);
  await owner.post(`/admin/orders/${o.id}/payments/${pay.id}`, { action: 'verify' });
  assert.equal(orderByNumber(o.order_number).payment_status, 'paid');
});

test('uploads must be real images', async () => {
  const owner = new Client();
  await owner.login('ummesalmalima4@gmail.com', 'Owner#Test2026!');
  await owner.get('/admin/banners/new');
  const before = db.value('SELECT COUNT(*) FROM banners');
  const form = new FormData();
  form.set('position', 'hero');
  form.set('title_en', 'Fake');
  form.set('image', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'evil.png');
  const r = await owner.postForm('/admin/banners', form);
  assert.equal(r.status, 302);
  assert.equal(db.value('SELECT COUNT(*) FROM banners'), before, 'fake image rejected');
  // A real 1×1 PNG is accepted.
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4b00000000049454e44ae426082', 'hex');
  const ok = new FormData();
  ok.set('position', 'promo');
  ok.set('title_en', 'Real');
  ok.set('is_active', '1');
  ok.set('image', new Blob([png], { type: 'image/png' }), 'real.png');
  await owner.get('/admin/banners/new');
  const r2 = await owner.postForm('/admin/banners', ok);
  assert.equal(r2.status, 302);
  assert.equal(db.value('SELECT COUNT(*) FROM banners'), before + 1);
});

test('owner can remove all demo data', async () => {
  const owner = new Client();
  await owner.login('ummesalmalima4@gmail.com', 'Owner#Test2026!');
  await owner.get('/admin/settings');
  const r = await owner.post('/admin/settings/remove-demo', {});
  assert.equal(r.status, 302);
  assert.equal(db.value('SELECT COUNT(*) FROM users WHERE is_demo = 1'), 0);
  assert.equal(db.value('SELECT COUNT(*) FROM products WHERE is_demo = 1'), 0);
  assert.ok(db.get("SELECT id FROM users WHERE role = 'owner'"), 'owner kept');
  assert.ok(db.value('SELECT COUNT(*) FROM categories') > 0, 'categories kept');
  assert.equal((await new Client().get('/')).status, 200);
});

test('login is rate limited', async () => {
  const c = new Client();
  await c.get('/login');
  let last;
  for (let i = 0; i < 12; i++) last = await c.post('/login', { identifier: 'nobody@example.com', password: 'wrong' });
  assert.equal(last.status, 429);
});
