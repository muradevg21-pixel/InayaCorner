'use strict';
/** Customer dashboard. Every query is scoped to req.user.id (customers can only see their own data). */
const express = require('express');
const db = require('../db');
const h = require('../lib/helpers');
const auth = require('../lib/auth');
const catalog = require('../lib/catalog');
const loyalty = require('../lib/loyalty');
const settings = require('../lib/settings');
const { DISTRICTS, DISTRICT_SET } = require('../lib/i18n');

const router = express.Router();

router.use(auth.requireLogin, (req, res, next) => {
  if (req.user.role === 'customer') return next();
  return res.redirect(req.user.role === 'seller' ? '/seller' : '/admin');
});

function page(res, view, locals) {
  res.page(view, { ...locals, noIndex: true }, 'layouts/main');
}

router.get('/', (req, res) => {
  const uid = req.user.id;
  const stats = {
    orders: db.value('SELECT COUNT(*) FROM orders WHERE user_id = ?', uid),
    active: db.value("SELECT COUNT(*) FROM orders WHERE user_id = ? AND status IN ('pending','confirmed','processing','shipped')", uid),
    wishlist: db.value('SELECT COUNT(*) FROM wishlist WHERE user_id = ?', uid),
    points: req.user.loyalty_points,
    spent: db.value("SELECT COALESCE(SUM(total), 0) FROM orders WHERE user_id = ? AND status = 'delivered'", uid),
  };
  const recent = db.all('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 5', uid);
  page(res, 'account/dashboard', { title: req.i18n.tt('My account', 'আমার অ্যাকাউন্ট'), section: 'overview', stats, recent, pointValue: settings.getNum('point_value', 1) });
});

router.get('/orders', (req, res) => {
  const status = h.str(req.query.status, 20);
  const where = ['user_id = ?'];
  const params = [req.user.id];
  if (status) { where.push('status = ?'); params.push(status); }
  const total = db.value(`SELECT COUNT(*) FROM orders WHERE ${where.join(' AND ')}`, ...params);
  const pg = h.paginate(total, h.int(req.query.page, 1), 10);
  const list = db.all(`SELECT * FROM orders WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ? OFFSET ?`, ...params, pg.perPage, pg.offset);
  for (const o of list) {
    o.items = db.all('SELECT name_bn, name_en, image, quantity FROM order_items WHERE order_id = ? LIMIT 4', o.id);
  }
  page(res, 'account/orders', { title: req.i18n.tt('My orders', 'আমার অর্ডার'), section: 'orders', list, pg, status });
});

router.get('/wishlist', (req, res) => {
  const ids = db.all('SELECT product_id FROM wishlist WHERE user_id = ? ORDER BY created_at DESC', req.user.id).map((r) => r.product_id);
  const items = ids.length ? catalog.listProducts({ lang: req.lang, ids, limit: 60 }) : [];
  items.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  page(res, 'account/wishlist', { title: req.i18n.tt('My wishlist', 'আমার উইশলিস্ট'), section: 'wishlist', items });
});

router.get('/points', (req, res) => {
  page(res, 'account/points', {
    title: req.i18n.tt('Reward points', 'রিওয়ার্ড পয়েন্ট'),
    section: 'points',
    history: loyalty.history(req.user.id),
    reasons: loyalty.REASONS,
    rules: { per100: settings.getNum('points_per_100', 1), value: settings.getNum('point_value', 1), maxPct: settings.getNum('max_points_percent', 20) },
  });
});

/* ------------------------------- Addresses ------------------------------- */
router.get('/addresses', (req, res) => {
  const list = db.all('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC', req.user.id);
  page(res, 'account/addresses', { title: req.i18n.tt('My addresses', 'আমার ঠিকানা'), section: 'addresses', list });
});

function addressForm(req, res, { address, errors = [], status = 200 }) {
  res.status(status);
  page(res, 'account/address-form', { title: req.i18n.tt('Address', 'ঠিকানা'), section: 'addresses', address, errors, districts: DISTRICTS });
}

function parseAddress(req) {
  const { tt } = req.i18n;
  const b = req.body;
  const a = {
    label: h.str(b.label, 30),
    full_name: h.str(b.full_name, 80),
    phone: h.normalizePhone(b.phone),
    district: DISTRICT_SET.has(b.district) ? b.district : '',
    area: h.str(b.area, 80),
    address_line: h.str(b.address_line, 250),
    is_default: h.checkbox(b.is_default),
  };
  const errors = [];
  if (a.full_name.length < 2) errors.push(tt('Please enter the full name.', 'পূর্ণ নাম লিখুন।'));
  if (!a.phone) errors.push(tt('Please enter a valid mobile number.', 'সঠিক মোবাইল নম্বর দিন।'));
  if (!a.district) errors.push(tt('Please select a district.', 'জেলা নির্বাচন করুন।'));
  if (!a.area) errors.push(tt('Please enter area / thana.', 'এলাকা / থানা লিখুন।'));
  if (a.address_line.length < 5) errors.push(tt('Please enter the full address.', 'পূর্ণ ঠিকানা লিখুন।'));
  return { a: { ...a, phone: a.phone || h.str(b.phone, 20) }, errors };
}

router.get('/addresses/new', (req, res) => addressForm(req, res, { address: { id: 0, full_name: req.user.name, phone: req.user.phone, is_default: 0 } }));

router.post('/addresses', (req, res) => {
  const { a, errors } = parseAddress(req);
  if (errors.length) return addressForm(req, res, { address: { id: 0, ...a }, errors, status: 422 });
  db.tx(() => {
    const first = !db.get('SELECT 1 FROM addresses WHERE user_id = ?', req.user.id);
    if (a.is_default || first) db.run('UPDATE addresses SET is_default = 0 WHERE user_id = ?', req.user.id);
    db.run(
      'INSERT INTO addresses (user_id, label, full_name, phone, district, area, address_line, is_default) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      req.user.id, a.label || null, a.full_name, a.phone, a.district, a.area, a.address_line, a.is_default || first ? 1 : 0,
    );
  });
  res.flash('success', req.i18n.tt('Address saved.', 'ঠিকানা সংরক্ষিত হয়েছে।'));
  res.redirect(h.safeNext(req.body.next, '/account/addresses'));
});

router.get('/addresses/:id/edit', (req, res, next) => {
  const address = db.get('SELECT * FROM addresses WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!address) return next();
  addressForm(req, res, { address });
});

router.post('/addresses/:id', (req, res, next) => {
  const existing = db.get('SELECT * FROM addresses WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!existing) return next();
  const { a, errors } = parseAddress(req);
  if (errors.length) return addressForm(req, res, { address: { id: existing.id, ...a }, errors, status: 422 });
  db.tx(() => {
    if (a.is_default) db.run('UPDATE addresses SET is_default = 0 WHERE user_id = ?', req.user.id);
    db.run(
      'UPDATE addresses SET label = ?, full_name = ?, phone = ?, district = ?, area = ?, address_line = ?, is_default = CASE WHEN ? = 1 THEN 1 ELSE is_default END WHERE id = ? AND user_id = ?',
      a.label || null, a.full_name, a.phone, a.district, a.area, a.address_line, a.is_default, existing.id, req.user.id,
    );
  });
  res.flash('success', req.i18n.tt('Address updated.', 'ঠিকানা আপডেট হয়েছে।'));
  res.redirect('/account/addresses');
});

router.post('/addresses/:id/default', (req, res) => {
  const a = db.get('SELECT id FROM addresses WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (a) {
    db.tx(() => {
      db.run('UPDATE addresses SET is_default = 0 WHERE user_id = ?', req.user.id);
      db.run('UPDATE addresses SET is_default = 1 WHERE id = ?', a.id);
    });
  }
  res.redirect('/account/addresses');
});

router.post('/addresses/:id/delete', (req, res) => {
  const a = db.get('SELECT id, is_default FROM addresses WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (a) {
    db.run('DELETE FROM addresses WHERE id = ?', a.id);
    if (a.is_default) db.run('UPDATE addresses SET is_default = 1 WHERE id = (SELECT id FROM addresses WHERE user_id = ? ORDER BY id DESC LIMIT 1)', req.user.id);
    res.flash('info', req.i18n.tt('Address deleted.', 'ঠিকানা মুছে ফেলা হয়েছে।'));
  }
  res.redirect('/account/addresses');
});

/* ---------------------------- Profile & password ---------------------------- */
router.get('/profile', (req, res) => {
  page(res, 'account/profile', { title: req.i18n.tt('My profile', 'আমার প্রোফাইল'), section: 'profile', form: req.user });
});

router.post('/profile', (req, res) => {
  const { tt } = req.i18n;
  const form = { name: h.str(req.body.name, 80), phone: h.str(req.body.phone, 20), email: h.str(req.body.email, 120).toLowerCase() };
  const phone = h.normalizePhone(form.phone);
  const errors = [];
  if (form.name.length < 2) errors.push(tt('Please enter your name.', 'আপনার নাম লিখুন।'));
  if (!phone) errors.push(tt('Please enter a valid mobile number.', 'সঠিক মোবাইল নম্বর দিন।'));
  if (form.email && !h.isEmail(form.email)) errors.push(tt('Please enter a valid email address.', 'সঠিক ইমেইল ঠিকানা দিন।'));
  if (phone && db.get('SELECT id FROM users WHERE phone = ? AND id != ?', phone, req.user.id)) errors.push(tt('This mobile number is used by another account.', 'এই মোবাইল নম্বরটি অন্য অ্যাকাউন্টে ব্যবহৃত।'));
  if (form.email && db.get('SELECT id FROM users WHERE email = ? AND id != ?', form.email, req.user.id)) errors.push(tt('This email is used by another account.', 'এই ইমেইলটি অন্য অ্যাকাউন্টে ব্যবহৃত।'));
  if (errors.length) {
    res.status(422);
    return page(res, 'account/profile', { title: tt('My profile', 'আমার প্রোফাইল'), section: 'profile', form, errors });
  }
  db.run("UPDATE users SET name = ?, phone = ?, email = ?, updated_at = datetime('now') WHERE id = ?", form.name, phone, form.email || null, req.user.id);
  res.flash('success', tt('Profile updated.', 'প্রোফাইল আপডেট হয়েছে।'));
  res.redirect('/account/profile');
});

router.get('/password', (req, res) => {
  page(res, 'account/password', { title: req.i18n.tt('Change password', 'পাসওয়ার্ড পরিবর্তন'), section: 'password' });
});

router.post('/password', async (req, res) => {
  const { tt } = req.i18n;
  const u = db.get('SELECT password_hash FROM users WHERE id = ?', req.user.id);
  const current = String(req.body.current || '');
  const pw = String(req.body.password || '');
  let error = null;
  if (!(await auth.verifyPassword(current, u.password_hash))) error = tt('Your current password is incorrect.', 'বর্তমান পাসওয়ার্ডটি সঠিক নয়।');
  else if (pw.length < 8) error = tt('New password must be at least 8 characters.', 'নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।');
  else if (pw !== String(req.body.password_confirm || '')) error = tt('New passwords do not match.', 'নতুন পাসওয়ার্ড দুটি মিলছে না।');
  if (error) {
    res.status(422);
    return page(res, 'account/password', { title: tt('Change password', 'পাসওয়ার্ড পরিবর্তন'), section: 'password', error });
  }
  db.run("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?", await auth.hashPassword(pw), req.user.id);
  // Sign out other devices: drop every other session of this user.
  db.run('DELETE FROM sessions WHERE (sess LIKE ? OR sess LIKE ?) AND sid != ?', `%"userId":${req.user.id},%`, `%"userId":${req.user.id}}%`, req.sessionID);
  res.flash('success', tt('Password changed successfully.', 'পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে।'));
  res.redirect('/account/password');
});

module.exports = router;
