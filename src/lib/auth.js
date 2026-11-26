'use strict';
/**
 * Authentication & role-based access control.
 * Every protected route uses these middlewares — authorization is enforced on the server,
 * never just by hiding buttons in the UI.
 */
const crypto = require('crypto');
const { promisify } = require('util');
const db = require('../db');
const h = require('./helpers');

const scrypt = promisify(crypto.scrypt);
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(password), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function verifyPassword(password, stored) {
  try {
    const [algo, N, r, p, saltB64, keyB64] = String(stored).split('$');
    if (algo !== 'scrypt') return false;
    const expected = Buffer.from(keyB64, 'base64');
    const key = await scrypt(String(password), Buffer.from(saltB64, 'base64'), expected.length, {
      N: +N, r: +r, p: +p,
    });
    return crypto.timingSafeEqual(key, expected);
  } catch (_) {
    return false;
  }
}

// Admin permission catalogue. The Owner implicitly has all of them plus owner-only areas.
const PERMISSIONS = {
  products: ['Products & stock', 'পণ্য ও স্টক'],
  categories: ['Categories', 'ক্যাটাগরি'],
  orders: ['Orders', 'অর্ডার'],
  sellers: ['Sellers', 'সেলার'],
  customers: ['Customers', 'কাস্টমার'],
  banners: ['Homepage banners', 'হোমপেজ ব্যানার'],
  marketing: ['Coupons, flash sales & newsletter', 'কুপন, ফ্ল্যাশ সেল ও নিউজলেটার'],
  reviews: ['Reviews', 'রিভিউ'],
  content: ['Website content & support info', 'ওয়েবসাইট কনটেন্ট ও সাপোর্ট তথ্য'],
  reports: ['Reports', 'রিপোর্ট'],
};
const PERMISSION_KEYS = Object.keys(PERMISSIONS);

function parsePermissions(json) {
  try {
    const list = JSON.parse(json || '[]');
    return Array.isArray(list) ? list.filter((p) => PERMISSION_KEYS.includes(p)) : [];
  } catch (_) {
    return [];
  }
}

function can(user, perm) {
  if (!user) return false;
  if (user.role === 'owner') return true;
  return user.role === 'admin' && user.perms.includes(perm);
}

const isStaff = (u) => !!u && (u.role === 'owner' || u.role === 'admin');

/** Loads req.user from the session on every request. Blocked/deleted users are signed out. */
function loadUser(req, res, next) {
  req.user = null;
  const id = req.session && req.session.userId;
  if (id) {
    const u = db.get(
      'SELECT id, role, name, email, phone, status, permissions, loyalty_points, is_demo, created_at FROM users WHERE id = ?',
      id,
    );
    let ok = !!u && u.status === 'active';
    if (ok && u.role === 'seller') {
      const sp = db.get('SELECT status FROM seller_profiles WHERE user_id = ?', u.id);
      ok = !!sp && sp.status === 'active';
    }
    if (ok) {
      req.user = { ...u, perms: u.role === 'owner' ? PERMISSION_KEYS.slice() : parsePermissions(u.permissions) };
    } else {
      delete req.session.userId;
    }
  }
  res.locals.user = req.user;
  res.locals.can = (perm) => can(req.user, perm);
  res.locals.isStaff = isStaff(req.user);
  next();
}

function deny(req, res) {
  res.status(403);
  if (h.wantsJson(req)) return res.json({ ok: false, error: 'forbidden' });
  return res.page('errors/403', { title: '403' });
}

function requireLogin(req, res, next) {
  if (!req.user) {
    if (h.wantsJson(req)) return res.status(401).json({ ok: false, error: 'login_required', redirect: '/login' });
    return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  }
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return requireLogin(req, res, next);
    if (!roles.includes(req.user.role)) return deny(req, res);
    next();
  };
}

const requireStaff = requireRole('owner', 'admin');
const requireOwner = requireRole('owner');
const requireSeller = requireRole('seller');

function requirePerm(perm) {
  return (req, res, next) => {
    if (!req.user) return requireLogin(req, res, next);
    if (!can(req.user, perm)) return deny(req, res);
    next();
  };
}

/** Regenerates the session on login (prevents session fixation) while keeping the guest cart. */
function login(req, user) {
  return new Promise((resolve, reject) => {
    const guestCart = (req.session && req.session.cart) || [];
    const guestOrders = (req.session && req.session.guestOrders) || [];
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId = user.id;
      req.session.guestOrders = guestOrders;
      db.run("UPDATE users SET last_login_at = datetime('now') WHERE id = ?", user.id);
      resolve(guestCart);
    });
  });
}

function logout(req) {
  return new Promise((resolve) => {
    if (!req.session) return resolve();
    req.session.destroy(() => resolve());
  });
}

function audit(req, action, entity, entityId, details) {
  try {
    db.run(
      'INSERT INTO audit_log (user_id, action, entity, entity_id, details, ip) VALUES (?, ?, ?, ?, ?, ?)',
      req.user ? req.user.id : null,
      action,
      entity || null,
      entityId || null,
      details ? (typeof details === 'string' ? details : JSON.stringify(details)).slice(0, 2000) : null,
      req.ip || null,
    );
  } catch (err) {
    console.error('audit log failed', err.message);
  }
}

module.exports = {
  hashPassword, verifyPassword, PERMISSIONS, PERMISSION_KEYS, parsePermissions, can, isStaff,
  loadUser, requireLogin, requireRole, requireStaff, requireOwner, requireSeller, requirePerm,
  deny, login, logout, audit,
};
