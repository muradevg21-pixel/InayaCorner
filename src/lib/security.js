'use strict';
/**
 * Security middleware:
 *  - CSRF: signed double-submit token (cookie + form field / X-CSRF-Token header) plus an
 *    Origin/Referer check for every state-changing request.
 *  - Simple in-memory rate limiter for login, registration and other abuse-prone endpoints.
 *  - Cookie-based flash messages (no session needed for guests).
 *  - SQLite-backed express-session store.
 */
const crypto = require('crypto');
const session = require('express-session');
const config = require('../config');
const db = require('../db');
const h = require('./helpers');

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
// Payment provider callbacks are verified server-to-server with the provider instead of CSRF tokens.
const CSRF_EXEMPT = [/^\/payment\/(bkash|ssl)\//];

function sign(value) {
  return crypto.createHmac('sha256', config.sessionSecret).update('csrf:' + value).digest('base64url');
}
function makeToken() {
  const r = crypto.randomBytes(18).toString('base64url');
  return `${r}.${sign(r)}`;
}
function validToken(t) {
  if (typeof t !== 'string' || !t.includes('.')) return false;
  const [r, sig] = t.split('.');
  const expected = sign(r);
  return sig && sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function allowedOrigins(req) {
  const set = new Set();
  try { set.add(new URL(config.baseUrl).origin); } catch (_) { /* ignore */ }
  set.add(`${req.protocol}://${req.get('host')}`);
  return set;
}

function originCheck(req, strict) {
  const allowed = allowedOrigins(req);
  const origin = req.get('origin');
  if (origin && origin !== 'null') return allowed.has(origin);
  const ref = req.get('referer');
  if (ref) {
    try { return allowed.has(new URL(ref).origin); } catch (_) { return false; }
  }
  return !strict;
}

function rejectCsrf(req, res) {
  res.status(403);
  const msg = res.locals.tt
    ? res.locals.tt('Your session expired. Please refresh the page and try again.', 'আপনার সেশনের মেয়াদ শেষ হয়েছে। পেজটি রিফ্রেশ করে আবার চেষ্টা করুন।')
    : 'Invalid security token';
  if (h.wantsJson(req)) return res.json({ ok: false, error: 'csrf', message: msg });
  return res.page('errors/403', { title: '403', message: msg });
}

function csrf(req, res, next) {
  const cookies = req.cookies || h.parseCookies(req.headers.cookie);
  let token = cookies.ic_csrf;
  if (!validToken(token)) {
    token = makeToken();
    res.cookie('ic_csrf', token, { httpOnly: true, sameSite: 'lax', secure: config.secureCookies, path: '/' });
  }
  req.csrfToken = token;
  res.locals.csrf = token;

  if (SAFE.has(req.method)) return next();
  if (CSRF_EXEMPT.some((re) => re.test(req.path))) return next();

  const multipart = /multipart\/form-data/i.test(req.get('content-type') || '');
  if (!originCheck(req, multipart)) return rejectCsrf(req, res);
  if (multipart) {
    // Body not parsed yet — the upload middleware verifies the token after parsing.
    req.csrfDeferred = true;
    return next();
  }
  const sent = (req.body && req.body._csrf) || req.get('x-csrf-token');
  if (!same(sent, token)) return rejectCsrf(req, res);
  next();
}

/** Used after multer has parsed a multipart body. */
function verifyDeferredCsrf(req) {
  const sent = (req.body && req.body._csrf) || req.get('x-csrf-token');
  return same(sent, req.csrfToken);
}

function rateLimit({ windowMs, max, name, keyFn }) {
  const hits = new Map();
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, windowMs);
  timer.unref();
  return (req, res, next) => {
    const key = `${name}:${keyFn ? keyFn(req) : req.ip}`;
    const now = Date.now();
    let e = hits.get(key);
    if (!e || e.reset < now) {
      e = { count: 0, reset: now + windowMs };
      hits.set(key, e);
    }
    e.count++;
    if (e.count > max) {
      res.status(429);
      const msg = res.locals.tt
        ? res.locals.tt('Too many attempts. Please wait a few minutes and try again.', 'অনেকবার চেষ্টা করা হয়েছে। কয়েক মিনিট পর আবার চেষ্টা করুন।')
        : 'Too many requests';
      if (h.wantsJson(req)) return res.json({ ok: false, error: 'rate_limited', message: msg });
      return res.page('errors/429', { title: '429', message: msg });
    }
    next();
  };
}

/** Flash messages via a short-lived cookie: res.flash('success'|'error'|'info', message). */
function flash(req, res, next) {
  const cookies = req.cookies || h.parseCookies(req.headers.cookie);
  let messages = [];
  if (cookies.ic_flash) {
    try { messages = JSON.parse(cookies.ic_flash); } catch (_) { messages = []; }
    res.clearCookie('ic_flash', { path: '/' });
  }
  res.locals.flashes = Array.isArray(messages) ? messages.slice(0, 5) : [];
  const pending = [];
  res.flash = (type, message) => {
    pending.push({ type, message: String(message).slice(0, 300) });
    res.cookie('ic_flash', JSON.stringify(pending), {
      httpOnly: true, sameSite: 'lax', secure: config.secureCookies, maxAge: 60 * 1000, path: '/',
    });
  };
  next();
}

class SQLiteStore extends session.Store {
  constructor() {
    super();
    const t = setInterval(() => {
      try { db.run('DELETE FROM sessions WHERE expires < ?', Date.now()); } catch (_) { /* ignore */ }
    }, 60 * 60 * 1000);
    t.unref();
  }
  get(sid, cb) {
    try {
      const row = db.get('SELECT sess, expires FROM sessions WHERE sid = ?', sid);
      if (!row || row.expires < Date.now()) return cb(null, null);
      cb(null, JSON.parse(row.sess));
    } catch (err) { cb(err); }
  }
  set(sid, sess, cb) {
    try {
      const exp = sess.cookie && sess.cookie.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + 86400000;
      db.run(
        'INSERT INTO sessions (sid, sess, expires) VALUES (?, ?, ?) ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expires = excluded.expires',
        sid, JSON.stringify(sess), exp,
      );
      cb && cb(null);
    } catch (err) { cb && cb(err); }
  }
  destroy(sid, cb) {
    try { db.run('DELETE FROM sessions WHERE sid = ?', sid); cb && cb(null); } catch (err) { cb && cb(err); }
  }
  touch(sid, sess, cb) {
    try {
      const exp = sess.cookie && sess.cookie.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + 86400000;
      db.run('UPDATE sessions SET expires = ? WHERE sid = ?', exp, sid);
      cb && cb(null);
    } catch (err) { cb && cb(err); }
  }
}

function sessionMiddleware() {
  return session({
    name: 'ic_sid',
    secret: config.sessionSecret,
    store: new SQLiteStore(),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.secureCookies,
      maxAge: 14 * 24 * 60 * 60 * 1000,
    },
  });
}

module.exports = { csrf, verifyDeferredCsrf, rateLimit, flash, sessionMiddleware, rejectCsrf };
