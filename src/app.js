'use strict';
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const config = require('./config');
const db = require('./db');
const migrate = require('./db/migrate');
const settings = require('./lib/settings');
const h = require('./lib/helpers');
const { makeI18n, LANGS } = require('./lib/i18n');
const security = require('./lib/security');
const auth = require('./lib/auth');
const cart = require('./lib/cart');
const catalog = require('./lib/catalog');

// Cache-busting token for CSS/JS (changes on each deploy/restart).
const ASSET_VERSION = Date.now().toString(36);

function createApp() {
  migrate();
  const app = express();
  app.set('view engine', 'ejs');
  // An array lets EJS resolve includes such as include('partials/header') from any template folder.
  app.set('views', [path.join(__dirname, 'views')]);
  app.set('trust proxy', config.trustProxy);
  app.set('query parser', 'simple');
  app.disable('x-powered-by');
  if (config.isProd) app.set('view cache', true);

  /* ---------- Security headers (CSP with a per-request nonce for the few inline scripts) ---------- */
  app.use((req, res, next) => {
    res.locals.nonce = crypto.randomBytes(16).toString('base64');
    next();
  });
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", (req, res) => `'nonce-${res.locals.nonce}'`, 'https://www.googletagmanager.com', 'https://connect.facebook.net'],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:', 'https://www.facebook.com', 'https://*.google-analytics.com', 'https://*.googletagmanager.com'],
          connectSrc: ["'self'", 'https://*.google-analytics.com', 'https://*.analytics.google.com', 'https://www.facebook.com'],
          fontSrc: ["'self'", 'data:'],
          formAction: ["'self'", 'https:'],
          frameAncestors: ["'self'"],
          objectSrc: ["'none'"],
          upgradeInsecureRequests: config.secureCookies ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
      hsts: config.secureCookies ? undefined : false,
    }),
  );

  /* ---------- Static files ---------- */
  app.use(express.static(path.join(config.ROOT, 'public'), { maxAge: config.isProd ? '7d' : 0 }));
  app.use(
    '/uploads',
    express.static(config.uploadDir, {
      maxAge: config.isProd ? '30d' : 0,
      setHeaders: (res) => {
        res.set('X-Content-Type-Options', 'nosniff');
        res.set('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
      },
    }),
  );

  /* ---------- Cookies, language, view helpers ---------- */
  app.use((req, res, next) => {
    req.cookies = h.parseCookies(req.headers.cookie);
    let lang = req.cookies.ic_lang;
    if (!LANGS.includes(lang)) lang = settings.get('default_lang');
    if (!LANGS.includes(lang)) lang = 'bn';
    req.lang = lang;
    req.i18n = makeI18n(lang);
    Object.assign(res.locals, req.i18n);
    res.locals.s = settings.all();
    res.locals.h = h;
    res.locals.path = req.path;
    res.locals.query = req.query;
    res.locals.url = req.originalUrl;
    res.locals.baseUrl = config.baseUrl;
    res.locals.demoMode = config.paymentDemoMode;
    res.locals.title = '';
    res.locals.icon = (name, cls = '') => `<svg class="i ${cls}" aria-hidden="true"><use href="/img/icons.svg#${name}"></use></svg>`;
    res.locals.assetV = ASSET_VERSION;
    // Safe defaults so any page (including early error pages such as a CSRF rejection) can render.
    res.locals.user = null;
    res.locals.can = () => false;
    res.locals.isStaff = false;
    res.locals.csrf = '';
    res.locals.flashes = [];
    res.locals.cartCount = 0;
    res.locals.wishIds = new Set();
    res.locals.navCats = catalog.activeTree();
    res.locals.footerPages = db.all('SELECT slug, title_bn, title_en FROM pages WHERE is_active = 1 AND show_in_footer = 1 ORDER BY sort_order, id');
    res.locals.waNumberLink = h.waLink(settings.get('whatsapp'));
    res.locals.messengerLink = settings.get('messenger_url') || settings.get('facebook_url');

    /** Render `view` inside a layout. */
    res.page = (view, locals = {}, layout = 'layouts/main') => {
      res.render(view, locals, (err, body) => {
        if (err) return req.next(err);
        res.render(layout, { ...locals, body, view }, (err2, html) => {
          if (err2) return req.next(err2);
          res.send(html);
        });
      });
    };
    next();
  });

  /* ---------- Body parsing, sessions, flash, CSRF, user ---------- */
  app.use(express.urlencoded({ extended: false, limit: '300kb', parameterLimit: 3000 }));
  app.use(express.json({ limit: '100kb' }));
  app.use(security.sessionMiddleware());
  app.use(security.flash);
  app.use(security.csrf);
  app.use(auth.loadUser);

  app.use((req, res, next) => {
    res.locals.cartCount = cart.count(req);
    res.locals.wishIds = req.user
      ? new Set(db.all('SELECT product_id FROM wishlist WHERE user_id = ?', req.user.id).map((r) => r.product_id))
      : new Set();
    next();
  });

  /* ---------- Routes ---------- */
  app.use(require('./routes/shop'));
  app.use(require('./routes/auth'));
  app.use(require('./routes/cart'));
  app.use(require('./routes/checkout'));
  app.use(require('./routes/payment'));
  app.use('/api', require('./routes/api'));
  app.use('/account', require('./routes/account'));
  app.use('/seller', require('./routes/seller'));
  app.use('/admin', require('./routes/admin'));

  /* ---------- 404 & errors ---------- */
  app.use((req, res) => {
    res.status(404);
    if (h.wantsJson(req)) return res.json({ ok: false, error: 'not_found' });
    res.page('errors/404', { title: '404' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    if (res.headersSent) return;
    res.status(status);
    if (h.wantsJson(req)) return res.json({ ok: false, error: status === 413 ? 'too_large' : 'server_error' });
    if (req._renderingError || !res.page) return res.type('text').send('Something went wrong.');
    req._renderingError = true;
    res.page('errors/500', { title: String(status), error: config.isProd ? null : err, status });
  });

  return app;
}

module.exports = { createApp };
