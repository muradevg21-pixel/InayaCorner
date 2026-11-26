'use strict';
/**
 * Admin area. Everything here requires an Owner or Admin account; each section additionally checks
 * a specific permission (owner-only sections use requireOwner). Checks run on the server for every
 * request, so hiding a menu item is never the only protection.
 */
const express = require('express');
const db = require('../../db');
const h = require('../../lib/helpers');
const auth = require('../../lib/auth');
const settings = require('../../lib/settings');

const router = express.Router();
router.use(auth.requireStaff);

router.use((req, res, next) => {
  res.locals.area = 'admin';
  res.locals.noIndex = true;
  res.locals.adminCounts = {
    pendingOrders: db.value("SELECT COUNT(*) FROM orders WHERE status = 'pending'"),
    pendingProducts: db.value("SELECT COUNT(*) FROM products WHERE status = 'pending'"),
    pendingReviews: db.value("SELECT COUNT(*) FROM reviews WHERE status = 'pending'"),
    pendingPayments: db.value("SELECT COUNT(*) FROM payments WHERE provider = 'manual' AND status = 'pending'"),
    unreadMessages: db.value('SELECT COUNT(*) FROM contact_messages WHERE is_read = 0'),
  };
  res.locals.demoAccounts = db.value('SELECT COUNT(*) FROM users WHERE is_demo = 1 AND role IN (\'admin\',\'seller\')');
  next();
});

router.get('/', (req, res) => {
  const today = "date(created_at, '+6 hours') = date('now', '+6 hours')";
  const month = "strftime('%Y-%m', created_at, '+6 hours') = strftime('%Y-%m', 'now', '+6 hours')";
  const stats = {
    todayOrders: db.value(`SELECT COUNT(*) FROM orders WHERE ${today}`),
    todayRevenue: db.value(`SELECT COALESCE(SUM(total), 0) FROM orders WHERE status != 'cancelled' AND ${today}`),
    monthRevenue: db.value(`SELECT COALESCE(SUM(total), 0) FROM orders WHERE status != 'cancelled' AND ${month}`),
    monthOrders: db.value(`SELECT COUNT(*) FROM orders WHERE status != 'cancelled' AND ${month}`),
    customers: db.value("SELECT COUNT(*) FROM users WHERE role = 'customer'"),
    sellers: db.value("SELECT COUNT(*) FROM users WHERE role = 'seller'"),
    products: db.value("SELECT COUNT(*) FROM products WHERE status = 'active'"),
    lowStock: db.value(
      `SELECT COUNT(*) FROM products p WHERE p.status = 'active' AND
       (CASE WHEN p.has_variants = 1 THEN (SELECT COALESCE(SUM(stock),0) FROM product_variants v WHERE v.product_id = p.id AND v.is_active = 1) ELSE p.stock END) <= ?`,
      settings.getNum('low_stock_threshold', 5),
    ),
    subscribers: db.value('SELECT COUNT(*) FROM newsletter_subscribers'),
  };
  const byStatus = Object.fromEntries(db.all('SELECT status, COUNT(*) AS n FROM orders GROUP BY status').map((r) => [r.status, r.n]));
  const daily = db.all(
    `SELECT date(created_at, '+6 hours') AS d, COUNT(*) AS orders, SUM(total) AS total FROM orders
     WHERE status != 'cancelled' AND created_at >= datetime('now', '-14 days') GROUP BY d ORDER BY d`,
  );
  const recent = db.all('SELECT * FROM orders ORDER BY id DESC LIMIT 8');
  const top = db.all(
    `SELECT oi.product_id, oi.name_bn, oi.name_en, SUM(oi.quantity) AS qty, SUM(oi.line_total) AS total
     FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE o.status != 'cancelled' AND o.created_at >= datetime('now', '-30 days') GROUP BY oi.product_id ORDER BY qty DESC LIMIT 6`,
  );
  res.page('admin/dashboard', { title: req.i18n.tt('Dashboard', 'ড্যাশবোর্ড'), section: 'dashboard', stats, byStatus, daily, recent, top }, 'layouts/dashboard');
});

/* ---------------------- Own profile (any staff member) ---------------------- */
router.get('/profile', (req, res) => {
  res.page('admin/profile', { title: req.i18n.tt('My profile', 'আমার প্রোফাইল'), section: 'profile' }, 'layouts/dashboard');
});

router.post('/profile', async (req, res) => {
  const { tt } = req.i18n;
  const name = h.str(req.body.name, 80);
  const email = h.str(req.body.email, 120).toLowerCase();
  const phone = h.normalizePhone(req.body.phone);
  if (name.length < 2 || (email && !h.isEmail(email))) {
    res.flash('error', tt('Please enter a valid name and email.', 'সঠিক নাম ও ইমেইল দিন।'));
  } else if (email && db.get('SELECT id FROM users WHERE email = ? AND id != ?', email, req.user.id)) {
    res.flash('error', tt('This email is used by another account.', 'এই ইমেইলটি অন্য অ্যাকাউন্টে ব্যবহৃত।'));
  } else if (phone && db.get('SELECT id FROM users WHERE phone = ? AND id != ?', phone, req.user.id)) {
    res.flash('error', tt('This mobile number is used by another account.', 'এই মোবাইল নম্বরটি অন্য অ্যাকাউন্টে ব্যবহৃত।'));
  } else {
    db.run("UPDATE users SET name = ?, email = ?, phone = COALESCE(?, phone), updated_at = datetime('now') WHERE id = ?", name, email || null, phone || null, req.user.id);
    res.flash('success', tt('Profile updated.', 'প্রোফাইল আপডেট হয়েছে।'));
  }
  res.redirect('/admin/profile');
});

router.post('/profile/password', async (req, res) => {
  const { tt } = req.i18n;
  const u = db.get('SELECT password_hash FROM users WHERE id = ?', req.user.id);
  const pw = String(req.body.password || '');
  if (!(await auth.verifyPassword(String(req.body.current || ''), u.password_hash))) res.flash('error', tt('Current password is incorrect.', 'বর্তমান পাসওয়ার্ড সঠিক নয়।'));
  else if (pw.length < 10 || pw !== String(req.body.password_confirm || '')) res.flash('error', tt('New passwords must match and be at least 10 characters for staff accounts.', 'স্টাফ অ্যাকাউন্টের নতুন পাসওয়ার্ড দুটি মিলতে হবে এবং কমপক্ষে ১০ অক্ষরের হতে হবে।'));
  else {
    db.run("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?", await auth.hashPassword(pw), req.user.id);
    db.run('DELETE FROM sessions WHERE (sess LIKE ? OR sess LIKE ?) AND sid != ?', `%"userId":${req.user.id},%`, `%"userId":${req.user.id}}%`, req.sessionID);
    auth.audit(req, 'password.change', 'user', req.user.id);
    res.flash('success', tt('Password changed.', 'পাসওয়ার্ড পরিবর্তন হয়েছে।'));
  }
  res.redirect('/admin/profile');
});

router.use(require('./products'));
router.use(require('./orders'));
router.use(require('./users'));
router.use(require('./marketing'));
router.use(require('./content'));

module.exports = router;
