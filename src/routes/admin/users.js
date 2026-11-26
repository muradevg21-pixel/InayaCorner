'use strict';
/**
 * Admin: sellers (created ONLY here), customers, and admin accounts (Owner only).
 * The Owner account can never be blocked, demoted or deleted from the UI.
 */
const express = require('express');
const db = require('../../db');
const h = require('../../lib/helpers');
const auth = require('../../lib/auth');
const loyalty = require('../../lib/loyalty');

const router = express.Router();
const D = 'layouts/dashboard';
const canSellers = auth.requirePerm('sellers');
const canCustomers = auth.requirePerm('customers');

async function validateAccount(req, { id = 0, requirePassword }) {
  const { tt } = req.i18n;
  const b = req.body;
  const form = { name: h.str(b.name, 80), email: h.str(b.email, 120).toLowerCase(), phone: h.str(b.phone, 20) };
  const phone = h.normalizePhone(form.phone);
  const errors = [];
  if (form.name.length < 2) errors.push(tt('Name is required.', 'নাম দিন।'));
  if (!h.isEmail(form.email)) errors.push(tt('A valid email is required (used to log in).', 'সঠিক ইমেইল দিন (লগইনের জন্য ব্যবহৃত হবে)।'));
  if (form.phone && !phone) errors.push(tt('Mobile number is not valid.', 'মোবাইল নম্বর সঠিক নয়।'));
  if (h.isEmail(form.email) && db.get('SELECT id FROM users WHERE email = ? AND id != ?', form.email, id)) errors.push(tt('This email is already used by another account.', 'এই ইমেইলটি অন্য অ্যাকাউন্টে ব্যবহৃত।'));
  if (phone && db.get('SELECT id FROM users WHERE phone = ? AND id != ?', phone, id)) errors.push(tt('This mobile number is already used by another account.', 'এই মোবাইল নম্বরটি অন্য অ্যাকাউন্টে ব্যবহৃত।'));
  const pw = String(b.password || '');
  if (requirePassword || pw) {
    if (pw.length < 10) errors.push(tt('Password must be at least 10 characters.', 'পাসওয়ার্ড কমপক্ষে ১০ অক্ষরের হতে হবে।'));
  }
  return { form: { ...form, phone: phone || form.phone }, phone, errors, hash: pw && pw.length >= 10 ? await auth.hashPassword(pw) : null };
}

/* --------------------------------- Sellers -------------------------------- */
router.get('/sellers', canSellers, (req, res) => {
  const list = db.all(
    `SELECT u.id, u.name, u.email, u.phone, u.status AS user_status, u.role, u.is_demo, u.created_at, sp.*,
       (SELECT COUNT(*) FROM products p WHERE p.seller_id = u.id) AS products,
       (SELECT COALESCE(SUM(oi.line_total), 0) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.seller_id = u.id AND o.status = 'delivered') AS sales
     FROM users u JOIN seller_profiles sp ON sp.user_id = u.id WHERE u.role IN ('owner','seller') ORDER BY sp.is_official DESC, u.id DESC`,
  );
  res.page('admin/sellers', { title: req.i18n.tt('Sellers', 'সেলার'), section: 'sellers', list }, D);
});

function sellerForm(req, res, { seller, errors = [], status = 200 }) {
  res.status(status);
  res.page('admin/seller-form', { title: seller.id ? req.i18n.tt('Edit seller', 'সেলার সম্পাদনা') : req.i18n.tt('Create seller account', 'সেলার অ্যাকাউন্ট তৈরি'), section: 'sellers', seller, errors }, D);
}

router.get('/sellers/new', canSellers, (req, res) => sellerForm(req, res, { seller: { id: 0, commission_rate: 10 } }));

router.post('/sellers', canSellers, async (req, res) => {
  const { tt } = req.i18n;
  const { form, phone, errors, hash } = await validateAccount(req, { requirePassword: true });
  const shop = { shop_name: h.str(req.body.shop_name, 80), commission_rate: h.clamp(h.float(req.body.commission_rate, 10), 0, 90), description_bn: h.str(req.body.description_bn, 1000), description_en: h.str(req.body.description_en, 1000) };
  if (!shop.shop_name) errors.push(tt('Shop name is required.', 'শপের নাম দিন।'));
  if (errors.length) return sellerForm(req, res, { seller: { id: 0, ...form, ...shop }, errors, status: 422 });
  const id = db.tx(() => {
    const r = db.run("INSERT INTO users (role, name, email, phone, password_hash) VALUES ('seller', ?, ?, ?, ?)", form.name, form.email, phone || null, hash);
    db.run(
      'INSERT INTO seller_profiles (user_id, shop_name, shop_slug, description_bn, description_en, commission_rate) VALUES (?, ?, ?, ?, ?, ?)',
      r.lastInsertRowid, shop.shop_name, h.uniqueSlug(db, 'seller_profiles', shop.shop_name, 0, 'shop_slug', 'user_id'), shop.description_bn, shop.description_en, shop.commission_rate,
    );
    return r.lastInsertRowid;
  });
  auth.audit(req, 'seller.create', 'user', id, form.email);
  res.flash('success', tt('Seller account created. Share the login email and password with the seller securely.', 'সেলার অ্যাকাউন্ট তৈরি হয়েছে। লগইন ইমেইল ও পাসওয়ার্ড নিরাপদে সেলারকে জানান।'));
  res.redirect('/admin/sellers');
});

function loadSeller(id) {
  return db.get(
    "SELECT u.id, u.name, u.email, u.phone, u.status AS user_status, u.role, sp.* FROM users u JOIN seller_profiles sp ON sp.user_id = u.id WHERE u.id = ? AND u.role = 'seller'",
    id,
  );
}

router.get('/sellers/:id/edit', canSellers, (req, res, next) => {
  const seller = loadSeller(h.int(req.params.id, 0));
  if (!seller) return next();
  sellerForm(req, res, { seller: { ...seller, id: seller.user_id } });
});

router.post('/sellers/:id', canSellers, async (req, res, next) => {
  const { tt } = req.i18n;
  const seller = loadSeller(h.int(req.params.id, 0));
  if (!seller) return next();
  const { form, phone, errors, hash } = await validateAccount(req, { id: seller.user_id, requirePassword: false });
  const shop = { shop_name: h.str(req.body.shop_name, 80), commission_rate: h.clamp(h.float(req.body.commission_rate, 10), 0, 90), description_bn: h.str(req.body.description_bn, 1000), description_en: h.str(req.body.description_en, 1000) };
  if (!shop.shop_name) errors.push(tt('Shop name is required.', 'শপের নাম দিন।'));
  if (errors.length) return sellerForm(req, res, { seller: { ...seller, ...form, ...shop, id: seller.user_id }, errors, status: 422 });
  db.tx(() => {
    db.run("UPDATE users SET name = ?, email = ?, phone = ?, updated_at = datetime('now') WHERE id = ?", form.name, form.email, phone || null, seller.user_id);
    if (hash) db.run('UPDATE users SET password_hash = ? WHERE id = ?', hash, seller.user_id);
    db.run('UPDATE seller_profiles SET shop_name = ?, commission_rate = ?, description_bn = ?, description_en = ? WHERE user_id = ?', shop.shop_name, shop.commission_rate, shop.description_bn, shop.description_en, seller.user_id);
  });
  auth.audit(req, 'seller.update', 'user', seller.user_id, hash ? 'password reset' : null);
  res.flash('success', tt('Seller updated.', 'সেলার আপডেট হয়েছে।'));
  res.redirect('/admin/sellers');
});

router.post('/sellers/:id/status', canSellers, (req, res) => {
  const seller = loadSeller(h.int(req.params.id, 0));
  if (seller) {
    const status = req.body.status === 'suspended' ? 'suspended' : 'active';
    db.run('UPDATE seller_profiles SET status = ? WHERE user_id = ?', status, seller.user_id);
    auth.audit(req, 'seller.' + status, 'user', seller.user_id);
    res.flash('success', status === 'suspended'
      ? req.i18n.tt('Seller suspended — their products are hidden and they cannot log in.', 'সেলার স্থগিত — তার পণ্য লুকানো থাকবে এবং লগইন করতে পারবে না।')
      : req.i18n.tt('Seller activated.', 'সেলার সক্রিয় করা হয়েছে।'));
  }
  res.redirect('/admin/sellers');
});

router.post('/sellers/:id/delete', canSellers, (req, res) => {
  const { tt } = req.i18n;
  const seller = loadSeller(h.int(req.params.id, 0));
  if (seller) {
    const hasHistory = db.get('SELECT 1 FROM order_items WHERE seller_id = ? LIMIT 1', seller.user_id);
    if (hasHistory) {
      db.run("UPDATE seller_profiles SET status = 'suspended' WHERE user_id = ?", seller.user_id);
      db.run("UPDATE products SET status = 'inactive' WHERE seller_id = ?", seller.user_id);
      res.flash('info', tt('This seller has order history, so the account was suspended and products hidden instead of deleted.', 'এই সেলারের অর্ডার ইতিহাস থাকায় অ্যাকাউন্ট মুছে না ফেলে স্থগিত ও পণ্য লুকানো হয়েছে।'));
    } else {
      db.tx(() => {
        db.run('DELETE FROM products WHERE seller_id = ?', seller.user_id);
        db.run('DELETE FROM users WHERE id = ?', seller.user_id);
      });
      res.flash('info', tt('Seller account deleted.', 'সেলার অ্যাকাউন্ট মুছে ফেলা হয়েছে।'));
    }
    auth.audit(req, 'seller.delete', 'user', seller.user_id, seller.email);
  }
  res.redirect('/admin/sellers');
});

/* -------------------------------- Customers ------------------------------- */
router.get('/customers', canCustomers, (req, res) => {
  const q = h.str(req.query.q, 80);
  const where = ["u.role = 'customer'"];
  const params = [];
  if (q) { const l = '%' + h.escapeLike(q) + '%'; where.push("(u.name LIKE ? ESCAPE '\\' OR u.phone LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\')"); params.push(l, l, l); }
  const total = db.value(`SELECT COUNT(*) FROM users u WHERE ${where.join(' AND ')}`, ...params);
  const pg = h.paginate(total, h.int(req.query.page, 1), 30);
  const list = db.all(
    `SELECT u.*, (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) AS orders,
       (SELECT COALESCE(SUM(total), 0) FROM orders o WHERE o.user_id = u.id AND o.status = 'delivered') AS spent
     FROM users u WHERE ${where.join(' AND ')} ORDER BY u.id DESC LIMIT ? OFFSET ?`,
    ...params, pg.perPage, pg.offset,
  );
  res.page('admin/customers', { title: req.i18n.tt('Customers', 'কাস্টমার'), section: 'customers', list, pg, q }, D);
});

router.get('/customers/:id', canCustomers, (req, res, next) => {
  const c = db.get("SELECT * FROM users WHERE id = ? AND role = 'customer'", h.int(req.params.id, 0));
  if (!c) return next();
  res.page('admin/customer', {
    title: c.name,
    section: 'customers',
    c,
    orders: db.all('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 50', c.id),
    addresses: db.all('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC', c.id),
    points: loyalty.history(c.id, 30),
    reasons: loyalty.REASONS,
  }, D);
});

router.post('/customers/:id/status', canCustomers, (req, res) => {
  const c = db.get("SELECT id FROM users WHERE id = ? AND role = 'customer'", h.int(req.params.id, 0));
  if (c) {
    const status = req.body.status === 'blocked' ? 'blocked' : 'active';
    db.run("UPDATE users SET status = ?, updated_at = datetime('now') WHERE id = ?", status, c.id);
    auth.audit(req, 'customer.' + status, 'user', c.id);
    res.flash('success', req.i18n.tt('Customer status updated.', 'কাস্টমারের স্ট্যাটাস আপডেট হয়েছে।'));
  }
  res.redirect(`/admin/customers/${h.int(req.params.id, 0)}`);
});

router.post('/customers/:id/points', canCustomers, (req, res) => {
  const c = db.get("SELECT id FROM users WHERE id = ? AND role = 'customer'", h.int(req.params.id, 0));
  const pts = h.int(req.body.points, 0);
  if (c && pts) {
    loyalty.add(c.id, pts, 'adjust', null, h.str(req.body.note, 200) || null);
    auth.audit(req, 'customer.points', 'user', c.id, pts);
    res.flash('success', req.i18n.tt('Points adjusted.', 'পয়েন্ট সমন্বয় করা হয়েছে।'));
  }
  res.redirect(`/admin/customers/${h.int(req.params.id, 0)}`);
});

router.post('/customers/:id/password', canCustomers, async (req, res) => {
  const c = db.get("SELECT id FROM users WHERE id = ? AND role = 'customer'", h.int(req.params.id, 0));
  const pw = String(req.body.password || '');
  if (c && pw.length >= 8) {
    db.run("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?", await auth.hashPassword(pw), c.id);
    db.run('DELETE FROM sessions WHERE sess LIKE ? OR sess LIKE ?', `%"userId":${c.id},%`, `%"userId":${c.id}}%`);
    auth.audit(req, 'customer.password_reset', 'user', c.id);
    res.flash('success', req.i18n.tt('Password reset. Share it with the customer securely.', 'পাসওয়ার্ড রিসেট হয়েছে। নিরাপদে কাস্টমারকে জানান।'));
  } else {
    res.flash('error', req.i18n.tt('Password must be at least 8 characters.', 'পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।'));
  }
  res.redirect(`/admin/customers/${h.int(req.params.id, 0)}`);
});

/* ----------------------------- Admins (Owner) ----------------------------- */
router.get('/admins', auth.requireOwner, (req, res) => {
  const list = db.all("SELECT * FROM users WHERE role IN ('owner','admin') ORDER BY CASE role WHEN 'owner' THEN 0 ELSE 1 END, id");
  for (const u of list) u.perms = auth.parsePermissions(u.permissions);
  res.page('admin/admins', { title: req.i18n.tt('Admins & permissions', 'অ্যাডমিন ও অনুমতি'), section: 'admins', list, PERMISSIONS: auth.PERMISSIONS }, D);
});

function adminForm(req, res, { admin, errors = [], status = 200 }) {
  res.status(status);
  res.page('admin/admin-form', { title: admin.id ? req.i18n.tt('Edit admin', 'অ্যাডমিন সম্পাদনা') : req.i18n.tt('Create admin', 'অ্যাডমিন তৈরি'), section: 'admins', admin, errors, PERMISSIONS: auth.PERMISSIONS }, D);
}

const permsFrom = (body) => h.arr(body.perms).filter((p) => auth.PERMISSION_KEYS.includes(p));

router.get('/admins/new', auth.requireOwner, (req, res) => adminForm(req, res, { admin: { id: 0, perms: ['orders', 'products'] } }));

router.post('/admins', auth.requireOwner, async (req, res) => {
  const { form, phone, errors, hash } = await validateAccount(req, { requirePassword: true });
  const perms = permsFrom(req.body);
  if (errors.length) return adminForm(req, res, { admin: { id: 0, ...form, perms }, errors, status: 422 });
  const r = db.run("INSERT INTO users (role, name, email, phone, password_hash, permissions) VALUES ('admin', ?, ?, ?, ?, ?)", form.name, form.email, phone || null, hash, JSON.stringify(perms));
  auth.audit(req, 'admin.create', 'user', r.lastInsertRowid, { email: form.email, perms });
  res.flash('success', req.i18n.tt('Admin account created.', 'অ্যাডমিন অ্যাকাউন্ট তৈরি হয়েছে।'));
  res.redirect('/admin/admins');
});

const loadAdmin = (id) => {
  const u = db.get("SELECT * FROM users WHERE id = ? AND role = 'admin'", id);
  if (u) u.perms = auth.parsePermissions(u.permissions);
  return u;
};

router.get('/admins/:id/edit', auth.requireOwner, (req, res, next) => {
  const admin = loadAdmin(h.int(req.params.id, 0));
  if (!admin) return next();
  adminForm(req, res, { admin });
});

router.post('/admins/:id', auth.requireOwner, async (req, res, next) => {
  const admin = loadAdmin(h.int(req.params.id, 0));
  if (!admin) return next();
  const { form, phone, errors, hash } = await validateAccount(req, { id: admin.id, requirePassword: false });
  const perms = permsFrom(req.body);
  if (errors.length) return adminForm(req, res, { admin: { ...admin, ...form, perms }, errors, status: 422 });
  db.run("UPDATE users SET name = ?, email = ?, phone = ?, permissions = ?, updated_at = datetime('now') WHERE id = ?", form.name, form.email, phone || null, JSON.stringify(perms), admin.id);
  if (hash) {
    db.run('UPDATE users SET password_hash = ? WHERE id = ?', hash, admin.id);
    db.run('DELETE FROM sessions WHERE sess LIKE ? OR sess LIKE ?', `%"userId":${admin.id},%`, `%"userId":${admin.id}}%`);
  }
  auth.audit(req, 'admin.update', 'user', admin.id, { perms, passwordReset: !!hash });
  res.flash('success', req.i18n.tt('Admin updated.', 'অ্যাডমিন আপডেট হয়েছে।'));
  res.redirect('/admin/admins');
});

router.post('/admins/:id/status', auth.requireOwner, (req, res) => {
  const admin = loadAdmin(h.int(req.params.id, 0));
  if (admin) {
    const status = req.body.status === 'blocked' ? 'blocked' : 'active';
    db.run('UPDATE users SET status = ? WHERE id = ?', status, admin.id);
    if (status === 'blocked') db.run('DELETE FROM sessions WHERE sess LIKE ? OR sess LIKE ?', `%"userId":${admin.id},%`, `%"userId":${admin.id}}%`);
    auth.audit(req, 'admin.' + status, 'user', admin.id);
    res.flash('success', req.i18n.tt('Admin access updated.', 'অ্যাডমিনের অ্যাক্সেস আপডেট হয়েছে।'));
  }
  res.redirect('/admin/admins');
});

router.post('/admins/:id/delete', auth.requireOwner, (req, res) => {
  const admin = loadAdmin(h.int(req.params.id, 0));
  if (admin) {
    db.run('DELETE FROM sessions WHERE sess LIKE ? OR sess LIKE ?', `%"userId":${admin.id},%`, `%"userId":${admin.id}}%`);
    db.run('DELETE FROM users WHERE id = ?', admin.id);
    auth.audit(req, 'admin.delete', 'user', admin.id, admin.email);
    res.flash('info', req.i18n.tt('Admin access removed and account deleted.', 'অ্যাডমিন অ্যাক্সেস সরানো ও অ্যাকাউন্ট মুছে ফেলা হয়েছে।'));
  }
  res.redirect('/admin/admins');
});

module.exports = router;
