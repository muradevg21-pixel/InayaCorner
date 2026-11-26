'use strict';
/**
 * Seller dashboard. Sellers can only see and change THEIR OWN products and order lines.
 * Ownership is checked on the server for every product action (seller_id = req.user.id).
 */
const express = require('express');
const db = require('../db');
const h = require('../lib/helpers');
const auth = require('../lib/auth');
const catalog = require('../lib/catalog');
const productForm = require('../lib/productForm');
const { upload, filesOf, deleteUpload } = require('../lib/upload');
const settings = require('../lib/settings');

const router = express.Router();
router.use(auth.requireSeller);

const D = 'layouts/dashboard';
const render = (res, view, locals) => res.page(view, { area: 'seller', noIndex: true, ...locals }, D);

function ownProduct(req) {
  return db.get('SELECT * FROM products WHERE id = ? AND seller_id = ?', h.int(req.params.id, 0), req.user.id);
}

/* -------------------------------- Overview -------------------------------- */
router.get('/', (req, res) => {
  const sid = req.user.id;
  const delivered = "o.status = 'delivered'";
  const stats = {
    products: db.value('SELECT COUNT(*) FROM products WHERE seller_id = ?', sid),
    active: db.value("SELECT COUNT(*) FROM products WHERE seller_id = ? AND status = 'active'", sid),
    pending: db.value("SELECT COUNT(*) FROM products WHERE seller_id = ? AND status = 'pending'", sid),
    orders: db.value("SELECT COUNT(DISTINCT oi.order_id) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.seller_id = ? AND o.status != 'cancelled'", sid),
    openOrders: db.value("SELECT COUNT(DISTINCT oi.order_id) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.seller_id = ? AND o.status IN ('pending','confirmed','processing')", sid),
    revenue: db.value(`SELECT COALESCE(SUM(oi.line_total), 0) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.seller_id = ? AND ${delivered}`, sid),
    earnings: db.value(`SELECT COALESCE(SUM(oi.line_total * (100 - oi.commission_rate) / 100.0), 0) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.seller_id = ? AND ${delivered}`, sid),
    unitsSold: db.value(`SELECT COALESCE(SUM(oi.quantity), 0) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.seller_id = ? AND o.status != 'cancelled'`, sid),
  };
  const threshold = settings.getNum('low_stock_threshold', 5);
  const lowStock = db.all(
    `SELECT p.id, p.name_bn, p.name_en, p.has_variants,
       CASE WHEN p.has_variants = 1 THEN (SELECT COALESCE(SUM(stock),0) FROM product_variants v WHERE v.product_id = p.id AND v.is_active = 1) ELSE p.stock END AS qty
     FROM products p WHERE p.seller_id = ? AND p.status IN ('active','pending') AND qty <= ? ORDER BY qty ASC LIMIT 8`,
    sid, threshold,
  );
  const daily = db.all(
    `SELECT date(o.created_at, '+6 hours') AS d, SUM(oi.line_total) AS total FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE oi.seller_id = ? AND o.status != 'cancelled' AND o.created_at >= datetime('now', '-14 days') GROUP BY d ORDER BY d`,
    sid,
  );
  const top = db.all(
    `SELECT oi.name_bn, oi.name_en, SUM(oi.quantity) AS qty, SUM(oi.line_total) AS total FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE oi.seller_id = ? AND o.status != 'cancelled' GROUP BY oi.product_id ORDER BY qty DESC LIMIT 5`,
    sid,
  );
  const recent = db.all(
    `SELECT o.order_number, o.status, o.created_at, SUM(oi.line_total) AS my_total, SUM(oi.quantity) AS my_qty
     FROM orders o JOIN order_items oi ON oi.order_id = o.id WHERE oi.seller_id = ? GROUP BY o.id ORDER BY o.id DESC LIMIT 6`,
    sid,
  );
  const profile = db.get('SELECT * FROM seller_profiles WHERE user_id = ?', sid);
  render(res, 'seller/dashboard', { title: req.i18n.tt('Seller dashboard', 'সেলার ড্যাশবোর্ড'), section: 'overview', stats, lowStock, daily, top, recent, profile });
});

/* -------------------------------- Products -------------------------------- */
router.get('/products', (req, res) => {
  const status = h.str(req.query.status, 20);
  const q = h.str(req.query.q, 80);
  const where = ['p.seller_id = ?'];
  const params = [req.user.id];
  if (status) { where.push('p.status = ?'); params.push(status); }
  if (q) { where.push("(p.name_en LIKE ? ESCAPE '\\' OR p.name_bn LIKE ? ESCAPE '\\' OR p.sku LIKE ? ESCAPE '\\')"); const l = '%' + h.escapeLike(q) + '%'; params.push(l, l, l); }
  const total = db.value(`SELECT COUNT(*) FROM products p WHERE ${where.join(' AND ')}`, ...params);
  const pg = h.paginate(total, h.int(req.query.page, 1), 20);
  const list = db.all(
    `SELECT p.*, (SELECT path FROM product_images i WHERE i.product_id = p.id ORDER BY sort_order, id LIMIT 1) AS image,
       CASE WHEN p.has_variants = 1 THEN (SELECT COALESCE(SUM(stock),0) FROM product_variants v WHERE v.product_id = p.id AND v.is_active = 1) ELSE p.stock END AS qty
     FROM products p WHERE ${where.join(' AND ')} ORDER BY p.id DESC LIMIT ? OFFSET ?`,
    ...params, pg.perPage, pg.offset,
  );
  render(res, 'seller/products', { title: req.i18n.tt('My products', 'আমার পণ্য'), section: 'products', list, pg, status, q });
});

function formPage(req, res, { product, errors = [], status = 200 }) {
  res.status(status);
  render(res, 'dashboard/product-form', {
    title: product.id ? req.i18n.tt('Edit product', 'পণ্য সম্পাদনা') : req.i18n.tt('Add product', 'পণ্য যোগ করুন'),
    section: 'products',
    product,
    errors,
    isAdmin: false,
    categories: catalog.categoryOptions(),
    action: product.id ? `/seller/products/${product.id}` : '/seller/products',
    base: '/seller/products',
    needsApproval: settings.getBool('seller_product_approval'),
  });
}

const productUpload = upload('products', [{ name: 'images', maxCount: 8 }]);

router.get('/products/new', (req, res) => formPage(req, res, { product: productForm.emptyProduct() }));

router.post('/products', productUpload, (req, res) => {
  const { data, variants, errors } = productForm.parse(req.body, req.i18n, { isAdmin: false });
  const images = filesOf(req, 'images');
  if (errors.length) {
    images.forEach(deleteUpload);
    return formPage(req, res, { product: { ...productForm.emptyProduct(), ...data, variants, images: [] }, errors, status: 422 });
  }
  const id = productForm.save({ id: 0, data, variants, newImages: images, sellerId: req.user.id, isAdmin: false });
  auth.audit(req, 'product.create', 'product', id);
  const st = db.value('SELECT status FROM products WHERE id = ?', id);
  res.flash('success', st === 'pending'
    ? req.i18n.tt('Product submitted! It will go live after admin approval.', 'পণ্য জমা হয়েছে! অ্যাডমিন অনুমোদনের পর এটি প্রকাশিত হবে।')
    : req.i18n.tt('Product saved.', 'পণ্য সংরক্ষিত হয়েছে।'));
  res.redirect(`/seller/products/${id}/edit`);
});

router.get('/products/:id/edit', (req, res, next) => {
  const p = ownProduct(req);
  if (!p) return next();
  formPage(req, res, { product: productForm.loadProduct(p.id) });
});

router.post('/products/:id', productUpload, (req, res, next) => {
  const p = ownProduct(req);
  if (!p) {
    filesOf(req, 'images').forEach(deleteUpload);
    return next();
  }
  const { data, variants, errors } = productForm.parse(req.body, req.i18n, { isAdmin: false });
  const images = filesOf(req, 'images');
  if (errors.length) {
    images.forEach(deleteUpload);
    const current = productForm.loadProduct(p.id);
    return formPage(req, res, { product: { ...current, ...data, variants, id: p.id }, errors, status: 422 });
  }
  productForm.save({ id: p.id, data, variants, newImages: images, sellerId: req.user.id, isAdmin: false });
  auth.audit(req, 'product.update', 'product', p.id);
  res.flash('success', req.i18n.tt('Product updated.', 'পণ্য আপডেট হয়েছে।'));
  res.redirect(`/seller/products/${p.id}/edit`);
});

router.post('/products/:id/quick', (req, res, next) => {
  const p = ownProduct(req);
  if (!p) return next();
  const variantStocks = {};
  for (const [k, v] of Object.entries(req.body)) {
    const m = k.match(/^vstock_(\d+)$/);
    if (m) variantStocks[m[1]] = h.int(v, 0);
  }
  productForm.quickUpdate(p.id, { price: h.float(req.body.price, 0), stock: req.body.stock === undefined ? null : h.int(req.body.stock, 0), variantStocks });
  res.flash('success', req.i18n.tt('Price & stock updated.', 'দাম ও স্টক আপডেট হয়েছে।'));
  res.redirect(h.back(req, '/seller/products'));
});

router.post('/products/:id/delete', (req, res, next) => {
  const p = ownProduct(req);
  if (!p) return next();
  const result = productForm.remove(p.id);
  auth.audit(req, 'product.delete', 'product', p.id, result);
  res.flash('info', result === 'hidden'
    ? req.i18n.tt('This product has orders, so it was hidden instead of deleted.', 'এই পণ্যের অর্ডার থাকায় এটি মুছে না ফেলে লুকানো হয়েছে।')
    : req.i18n.tt('Product deleted.', 'পণ্য মুছে ফেলা হয়েছে।'));
  res.redirect('/seller/products');
});

router.post('/products/:id/images/:imageId/delete', (req, res, next) => {
  const p = ownProduct(req);
  if (!p) return next();
  productForm.deleteImage(p.id, h.int(req.params.imageId, 0));
  res.redirect(`/seller/products/${p.id}/edit#images`);
});

router.post('/products/:id/images/:imageId/primary', (req, res, next) => {
  const p = ownProduct(req);
  if (!p) return next();
  productForm.makePrimary(p.id, h.int(req.params.imageId, 0));
  res.redirect(`/seller/products/${p.id}/edit#images`);
});

/* --------------------------------- Orders --------------------------------- */
router.get('/orders', (req, res) => {
  const status = h.str(req.query.status, 20);
  const where = ['oi.seller_id = ?'];
  const params = [req.user.id];
  if (status) { where.push('o.status = ?'); params.push(status); }
  const total = db.value(`SELECT COUNT(DISTINCT o.id) FROM orders o JOIN order_items oi ON oi.order_id = o.id WHERE ${where.join(' AND ')}`, ...params);
  const pg = h.paginate(total, h.int(req.query.page, 1), 20);
  const list = db.all(
    `SELECT o.id, o.order_number, o.status, o.payment_status, o.created_at, o.ship_district, o.customer_name,
            SUM(oi.quantity) AS my_qty, SUM(oi.line_total) AS my_total
     FROM orders o JOIN order_items oi ON oi.order_id = o.id WHERE ${where.join(' AND ')}
     GROUP BY o.id ORDER BY o.id DESC LIMIT ? OFFSET ?`,
    ...params, pg.perPage, pg.offset,
  );
  render(res, 'seller/orders', { title: req.i18n.tt('My orders', 'আমার অর্ডার'), section: 'orders', list, pg, status });
});

router.get('/orders/:number', (req, res, next) => {
  const o = db.get(
    `SELECT o.id, o.order_number, o.status, o.payment_status, o.payment_method, o.created_at, o.customer_name, o.ship_district, o.ship_area, o.note
     FROM orders o WHERE o.order_number = ? AND EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.seller_id = ?)`,
    String(req.params.number).toUpperCase(), req.user.id,
  );
  if (!o) return next();
  // Only this seller's lines — never other sellers' items or the customer's phone/full address.
  const items = db.all('SELECT * FROM order_items WHERE order_id = ? AND seller_id = ?', o.id, req.user.id);
  const history = db.all('SELECT status, created_at FROM order_status_history WHERE order_id = ? ORDER BY id', o.id);
  render(res, 'seller/order', { title: o.order_number, section: 'orders', o, items, history });
});

/* --------------------------------- Profile -------------------------------- */
router.get('/profile', (req, res) => {
  const profile = db.get('SELECT * FROM seller_profiles WHERE user_id = ?', req.user.id);
  render(res, 'seller/profile', { title: req.i18n.tt('Shop profile', 'শপ প্রোফাইল'), section: 'profile', profile });
});

router.post('/profile', upload('sellers', [{ name: 'logo', maxCount: 1 }]), (req, res) => {
  const profile = db.get('SELECT * FROM seller_profiles WHERE user_id = ?', req.user.id);
  const shopName = h.str(req.body.shop_name, 80) || profile.shop_name;
  const logo = filesOf(req, 'logo')[0];
  if (logo && profile.logo) deleteUpload(profile.logo);
  db.run(
    'UPDATE seller_profiles SET shop_name = ?, description_bn = ?, description_en = ?, logo = COALESCE(?, logo) WHERE user_id = ?',
    shopName, h.str(req.body.description_bn, 1000), h.str(req.body.description_en, 1000), logo || null, req.user.id,
  );
  const phone = h.normalizePhone(req.body.phone);
  if (phone && !db.get('SELECT id FROM users WHERE phone = ? AND id != ?', phone, req.user.id)) {
    db.run('UPDATE users SET phone = ? WHERE id = ?', phone, req.user.id);
  }
  res.flash('success', req.i18n.tt('Shop profile updated.', 'শপ প্রোফাইল আপডেট হয়েছে।'));
  res.redirect('/seller/profile');
});

router.post('/password', async (req, res) => {
  const { tt } = req.i18n;
  const u = db.get('SELECT password_hash FROM users WHERE id = ?', req.user.id);
  const pw = String(req.body.password || '');
  if (!(await auth.verifyPassword(String(req.body.current || ''), u.password_hash))) res.flash('error', tt('Current password is incorrect.', 'বর্তমান পাসওয়ার্ড সঠিক নয়।'));
  else if (pw.length < 8 || pw !== String(req.body.password_confirm || '')) res.flash('error', tt('New passwords must match and be at least 8 characters.', 'নতুন পাসওয়ার্ড দুটি মিলতে হবে এবং কমপক্ষে ৮ অক্ষরের হতে হবে।'));
  else {
    db.run("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?", await auth.hashPassword(pw), req.user.id);
    res.flash('success', tt('Password changed.', 'পাসওয়ার্ড পরিবর্তন হয়েছে।'));
  }
  res.redirect('/seller/profile');
});

module.exports = router;
