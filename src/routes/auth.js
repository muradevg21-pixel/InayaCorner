'use strict';
/**
 * Customer registration & login for everyone. There is deliberately NO public seller/admin sign-up:
 * seller accounts are created by Admins, admin accounts by the Owner.
 */
const crypto = require('crypto');
const express = require('express');
const db = require('../db');
const h = require('../lib/helpers');
const auth = require('../lib/auth');
const cart = require('../lib/cart');
const settings = require('../lib/settings');
const loyalty = require('../lib/loyalty');
const mailer = require('../lib/mailer');
const config = require('../config');
const { rateLimit } = require('../lib/security');

const router = express.Router();
// Brute-force protection: 10 tries per account per IP, plus an overall cap per IP.
const loginAccountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 10, name: 'login-acct',
  keyFn: (req) => `${req.ip}:${String((req.body && req.body.identifier) || '').trim().toLowerCase().slice(0, 120)}`,
});
const loginIpLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 50, name: 'login-ip' });
const loginLimiter = [loginIpLimiter, loginAccountLimiter];
const registerLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 8, name: 'register' });
const resetLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 5, name: 'reset' });

let DUMMY_HASH = null;
auth.hashPassword('dummy-password-for-timing').then((x) => { DUMMY_HASH = x; });

function homeFor(user) {
  if (user.role === 'owner' || user.role === 'admin') return '/admin';
  if (user.role === 'seller') return '/seller';
  return '/account';
}

function findByIdentifier(identifier) {
  const id = String(identifier || '').trim();
  if (id.includes('@')) return db.get('SELECT * FROM users WHERE email = ?', id.toLowerCase());
  const phone = h.normalizePhone(id);
  return phone ? db.get('SELECT * FROM users WHERE phone = ?', phone) : null;
}

/* --------------------------------- Login --------------------------------- */
router.get('/login', (req, res) => {
  if (req.user) return res.redirect(homeFor(req.user));
  res.page('auth/login', { title: req.i18n.tt('Login', 'লগইন'), next: h.safeNext(req.query.next, ''), form: {} });
});

router.post('/login', loginLimiter, async (req, res) => {
  const { tt } = req.i18n;
  const identifier = h.str(req.body.identifier, 120);
  const password = String(req.body.password || '');
  const next = h.safeNext(req.body.next, '');
  const user = findByIdentifier(identifier);
  const ok = user ? await auth.verifyPassword(password, user.password_hash) : (await auth.verifyPassword(password, DUMMY_HASH || 'x'), false);
  const fail = (msg) => {
    res.status(401);
    res.page('auth/login', { title: tt('Login', 'লগইন'), next, form: { identifier }, error: msg });
  };
  if (!ok) return fail(tt('Incorrect phone/email or password.', 'ফোন/ইমেইল অথবা পাসওয়ার্ড সঠিক নয়।'));
  if (user.status !== 'active') return fail(tt('This account is blocked. Please contact support.', 'এই অ্যাকাউন্টটি ব্লক করা আছে। সাপোর্টে যোগাযোগ করুন।'));
  if (user.role === 'seller') {
    const sp = db.get('SELECT status FROM seller_profiles WHERE user_id = ?', user.id);
    if (!sp || sp.status !== 'active') return fail(tt('This seller account is suspended. Please contact the admin.', 'এই সেলার অ্যাকাউন্টটি স্থগিত। অ্যাডমিনের সাথে যোগাযোগ করুন।'));
  }
  const guestCart = await auth.login(req, user);
  if (user.role === 'customer') cart.mergeGuestCart(user.id, guestCart);
  res.flash('success', tt(`Welcome back, ${user.name}!`, `আবারও স্বাগতম, ${user.name}!`));
  const dest = next && !(user.role === 'customer' && /^\/(admin|seller)/.test(next)) ? next : homeFor(user);
  res.redirect(dest);
});

/* ------------------------------- Register -------------------------------- */
router.get('/register', (req, res) => {
  if (req.user) return res.redirect(homeFor(req.user));
  res.page('auth/register', { title: req.i18n.tt('Create account', 'অ্যাকাউন্ট খুলুন'), next: h.safeNext(req.query.next, ''), form: {} });
});

router.post('/register', registerLimiter, async (req, res) => {
  const { tt } = req.i18n;
  const form = {
    name: h.str(req.body.name, 80),
    phone: h.str(req.body.phone, 20),
    email: h.str(req.body.email, 120).toLowerCase(),
  };
  const next = h.safeNext(req.body.next, '');
  const password = String(req.body.password || '');
  const phone = h.normalizePhone(form.phone);
  const errors = [];
  if (form.name.length < 2) errors.push(tt('Please enter your full name.', 'আপনার পূর্ণ নাম লিখুন।'));
  if (!phone) errors.push(tt('Please enter a valid Bangladeshi mobile number (01XXXXXXXXX).', 'সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)।'));
  if (form.email && !h.isEmail(form.email)) errors.push(tt('Please enter a valid email address.', 'সঠিক ইমেইল ঠিকানা দিন।'));
  if (password.length < 8) errors.push(tt('Password must be at least 8 characters.', 'পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।'));
  if (password !== String(req.body.password_confirm || '')) errors.push(tt('Passwords do not match.', 'পাসওয়ার্ড দুটি মিলছে না।'));
  if (phone && db.get('SELECT id FROM users WHERE phone = ?', phone)) errors.push(tt('An account with this mobile number already exists.', 'এই মোবাইল নম্বরে ইতিমধ্যে অ্যাকাউন্ট আছে।'));
  if (form.email && db.get('SELECT id FROM users WHERE email = ?', form.email)) errors.push(tt('An account with this email already exists.', 'এই ইমেইলে ইতিমধ্যে অ্যাকাউন্ট আছে।'));
  if (errors.length) {
    res.status(422);
    return res.page('auth/register', { title: tt('Create account', 'অ্যাকাউন্ট খুলুন'), next, form, errors });
  }
  const hash = await auth.hashPassword(password);
  // Role is ALWAYS 'customer' here, whatever the request contains.
  const { lastInsertRowid: id } = db.run(
    "INSERT INTO users (role, name, email, phone, password_hash) VALUES ('customer', ?, ?, ?, ?)",
    form.name, form.email || null, phone, hash,
  );
  const bonus = settings.getNum('signup_bonus_points', 0);
  if (bonus > 0) loyalty.add(id, bonus, 'signup');
  const user = db.get('SELECT * FROM users WHERE id = ?', id);
  const guestCart = await auth.login(req, user);
  cart.mergeGuestCart(id, guestCart);
  res.flash('success', tt(`Welcome to InayaCorner, ${user.name}! 🎉`, `InayaCorner-এ স্বাগতম, ${user.name}! 🎉`));
  res.redirect(next || '/account');
});

/* -------------------------------- Logout --------------------------------- */
router.post('/logout', async (req, res) => {
  await auth.logout(req);
  res.clearCookie('ic_sid', { path: '/' });
  res.redirect('/');
});

/* ---------------------------- Password reset ----------------------------- */
router.get('/forgot-password', (req, res) => {
  res.page('auth/forgot', { title: req.i18n.tt('Forgot password', 'পাসওয়ার্ড ভুলে গেছেন') });
});

router.post('/forgot-password', resetLimiter, (req, res) => {
  const { tt } = req.i18n;
  const email = h.str(req.body.email, 120).toLowerCase();
  const user = h.isEmail(email) ? db.get("SELECT * FROM users WHERE email = ? AND status = 'active'", email) : null;
  if (user) {
    const token = crypto.randomBytes(32).toString('base64url');
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    db.run('DELETE FROM password_resets WHERE user_id = ?', user.id);
    db.run('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)', hash, user.id, Date.now() + 3600 * 1000);
    mailer.passwordReset(user, `${config.baseUrl}/reset-password/${token}`);
  }
  res.page('auth/forgot', {
    title: tt('Forgot password', 'পাসওয়ার্ড ভুলে গেছেন'),
    sent: true,
  });
});

function findReset(token) {
  const hash = crypto.createHash('sha256').update(String(token || '')).digest('hex');
  const row = db.get('SELECT * FROM password_resets WHERE token_hash = ? AND used = 0 AND expires_at > ?', hash, Date.now());
  return row ? { ...row, hash } : null;
}

router.get('/reset-password/:token', (req, res) => {
  const row = findReset(req.params.token);
  res.page('auth/reset', { title: req.i18n.tt('Set a new password', 'নতুন পাসওয়ার্ড সেট করুন'), invalid: !row, token: req.params.token });
});

router.post('/reset-password/:token', resetLimiter, async (req, res) => {
  const { tt } = req.i18n;
  const row = findReset(req.params.token);
  if (!row) return res.page('auth/reset', { title: tt('Set a new password', 'নতুন পাসওয়ার্ড সেট করুন'), invalid: true });
  const password = String(req.body.password || '');
  if (password.length < 8 || password !== String(req.body.password_confirm || '')) {
    res.status(422);
    return res.page('auth/reset', { title: tt('Set a new password', 'নতুন পাসওয়ার্ড সেট করুন'), token: req.params.token, error: tt('Passwords must match and be at least 8 characters.', 'পাসওয়ার্ড দুটি মিলতে হবে এবং কমপক্ষে ৮ অক্ষরের হতে হবে।') });
  }
  db.run("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?", await auth.hashPassword(password), row.user_id);
  db.run('UPDATE password_resets SET used = 1 WHERE token_hash = ?', row.hash);
  // Sign the user out everywhere.
  db.run('DELETE FROM sessions WHERE sess LIKE ? OR sess LIKE ?', `%"userId":${row.user_id},%`, `%"userId":${row.user_id}}%`);
  res.flash('success', tt('Password updated. Please log in.', 'পাসওয়ার্ড আপডেট হয়েছে। লগইন করুন।'));
  res.redirect('/login');
});

module.exports = router;
