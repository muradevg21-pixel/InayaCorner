'use strict';
/** Public storefront: home, listings, search, product pages, reviews, CMS pages, tracking, newsletter. */
const express = require('express');
const db = require('../db');
const h = require('../lib/helpers');
const catalog = require('../lib/catalog');
const settings = require('../lib/settings');
const auth = require('../lib/auth');
const orders = require('../lib/orders');
const { rateLimit } = require('../lib/security');
const config = require('../config');

const router = express.Router();
const formLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 12, name: 'forms' });

/* ------------------------------- Language ------------------------------- */
router.get('/lang/:code', (req, res) => {
  const code = ['bn', 'en'].includes(req.params.code) ? req.params.code : 'bn';
  res.cookie('ic_lang', code, { maxAge: 365 * 86400000, sameSite: 'lax', path: '/', secure: config.secureCookies });
  res.redirect(h.safeNext(req.query.next, h.back(req, '/')));
});

/* --------------------------------- Home --------------------------------- */
router.get('/', (req, res) => {
  const lang = req.lang;
  const viewed = String(req.cookies.ic_rv || '').split(',').map(Number).filter(Boolean);
  const flashSale = catalog.currentFlashSale();
  // One card per distinct comment so the homepage never repeats itself.
  let reviews = db.all(
    `SELECT r.*, p.name_bn, p.name_en, p.slug FROM reviews r JOIN products p ON p.id = r.product_id
     WHERE r.status = 'approved' AND r.is_featured = 1 GROUP BY r.comment ORDER BY r.created_at DESC LIMIT 6`,
  );
  if (reviews.length < 3) {
    reviews = db.all(
      `SELECT r.*, p.name_bn, p.name_en, p.slug FROM reviews r JOIN products p ON p.id = r.product_id
       WHERE r.status = 'approved' AND r.rating >= 4 AND r.comment IS NOT NULL AND r.comment != ''
       GROUP BY r.comment ORDER BY r.created_at DESC LIMIT 6`,
    );
  }
  res.page('shop/home', {
    isHome: true,
    banners: db.all("SELECT * FROM banners WHERE is_active = 1 AND position = 'hero' ORDER BY sort_order, id"),
    promos: db.all("SELECT * FROM banners WHERE is_active = 1 AND position = 'promo' ORDER BY sort_order, id LIMIT 3"),
    featuredCats: catalog.featuredCategories(),
    flashSale,
    flashItems: flashSale ? catalog.listProducts({ lang, flashOnly: true, sort: 'discount', limit: 12 }) : [],
    trending: catalog.listProducts({ lang, sort: 'trending', limit: 10 }),
    bestSellers: catalog.listProducts({ lang, sort: 'popular', limit: 10 }),
    newArrivals: catalog.listProducts({ lang, sort: 'newest', limit: 10 }),
    offers: catalog.listProducts({ lang, onSale: true, sort: 'discount', limit: 10 }),
    recommended: catalog.recommendations(viewed, lang, 10),
    reviews,
  });
});

/* ------------------------------- Listings ------------------------------- */
function listing(req, res, opts) {
  const { tt } = req.i18n;
  const q = req.query;
  const sort = catalog.SORTS[q.sort] ? q.sort : opts.defaultSort || (q.q ? 'popular' : 'newest');
  const filters = {
    q: h.str(q.q, 100),
    min: Math.max(0, h.int(q.min, 0)),
    max: Math.max(0, h.int(q.max, 0)),
    rating: h.clamp(h.int(q.rating, 0), 0, 5),
    inStock: q.stock === '1',
    onSale: q.sale === '1' || !!opts.onSale,
    flashOnly: !!opts.flashOnly,
    categoryId: opts.categoryId || h.int(q.cat, 0) || null,
    sellerId: opts.sellerId || null,
  };
  const result = catalog.listProducts({ lang: req.lang, ...filters, sort, page: h.int(q.page, 1), perPage: 24 });
  res.page('shop/listing', {
    title: opts.title,
    heading: opts.heading || opts.title,
    subheading: opts.subheading || '',
    result,
    filters,
    sort,
    base: req.path,
    category: opts.category || null,
    catPath: opts.category ? catalog.categoryPath(opts.category.id) : [],
    seller: opts.seller || null,
    flashSale: opts.flashSale || null,
    lockedSale: !!opts.onSale,
    metaDescription: opts.metaDescription,
    noIndex: !!filters.q,
    sortLabels: {
      newest: tt('Newest', 'নতুন'),
      popular: tt('Best selling', 'সর্বাধিক বিক্রিত'),
      price_asc: tt('Price: low to high', 'দাম: কম থেকে বেশি'),
      price_desc: tt('Price: high to low', 'দাম: বেশি থেকে কম'),
      rating: tt('Top rated', 'সেরা রেটিং'),
      trending: tt('Trending', 'ট্রেন্ডিং'),
      discount: tt('Biggest discount', 'সর্বোচ্চ ছাড়'),
    },
  });
}

router.get('/shop', (req, res) => listing(req, res, { title: req.i18n.tt('All products', 'সব পণ্য') }));

router.get('/search', (req, res) => {
  const q = h.str(req.query.q, 100);
  listing(req, res, {
    title: q ? req.i18n.tt(`Search: ${q}`, `অনুসন্ধান: ${q}`) : req.i18n.tt('Search', 'অনুসন্ধান'),
    heading: q ? req.i18n.tt(`Results for “${q}”`, `“${q}” এর ফলাফল`) : req.i18n.tt('All products', 'সব পণ্য'),
  });
});

router.get('/category/:slug', (req, res, next) => {
  const c = db.get('SELECT * FROM categories WHERE slug = ? AND is_active = 1', req.params.slug);
  if (!c) return next();
  const { L } = req.i18n;
  listing(req, res, { title: L(c, 'name'), category: catalog.categories().byId.get(c.id), categoryId: c.id, subheading: L(c, 'description'), metaDescription: L(c, 'description') });
});

router.get('/flash-sale', (req, res) => {
  const fs = catalog.currentFlashSale();
  listing(req, res, {
    title: fs ? req.i18n.L(fs, 'title') : req.i18n.tt('Flash Sale', 'ফ্ল্যাশ সেল'),
    flashOnly: true, flashSale: fs, defaultSort: 'discount',
    subheading: fs ? '' : req.i18n.tt('No flash sale is running right now — check back soon!', 'এই মুহূর্তে কোনো ফ্ল্যাশ সেল চলছে না — শিগগিরই আবার দেখুন!'),
  });
});
router.get('/new-arrivals', (req, res) => listing(req, res, { title: req.i18n.tt('New Arrivals', 'নতুন কালেকশন'), defaultSort: 'newest' }));
router.get('/best-sellers', (req, res) => listing(req, res, { title: req.i18n.tt('Best Sellers', 'বেস্ট সেলার'), defaultSort: 'popular' }));
router.get('/trending', (req, res) => listing(req, res, { title: req.i18n.tt('Trending Now', 'ট্রেন্ডিং'), defaultSort: 'trending' }));
router.get('/offers', (req, res) => listing(req, res, { title: req.i18n.tt('Special Offers', 'স্পেশাল অফার'), onSale: true, defaultSort: 'discount' }));

router.get('/store/:slug', (req, res, next) => {
  const seller = db.get(
    `SELECT sp.*, u.created_at AS joined FROM seller_profiles sp JOIN users u ON u.id = sp.user_id
     WHERE sp.shop_slug = ? AND sp.status = 'active' AND u.status = 'active'`,
    req.params.slug,
  );
  if (!seller) return next();
  listing(req, res, { title: seller.shop_name, seller, sellerId: seller.user_id, subheading: req.i18n.L(seller, 'description') });
});

/* ------------------------------ Product page ----------------------------- */
router.get('/p/:slug', (req, res, next) => {
  const lang = req.lang;
  const p = catalog.productDetails(req.params.slug, { lang, preview: req.user });
  if (!p) return next();
  if (!p.hidden) db.run('UPDATE products SET view_count = view_count + 1 WHERE id = ?', p.id);

  const rv = String(req.cookies.ic_rv || '').split(',').map(Number).filter((id) => id && id !== p.id);
  rv.unshift(p.id);
  res.cookie('ic_rv', rv.slice(0, 12).join(','), { maxAge: 30 * 86400000, sameSite: 'lax', httpOnly: true, path: '/' });

  const reviews = db.all("SELECT * FROM reviews WHERE product_id = ? AND status = 'approved' ORDER BY created_at DESC LIMIT 50", p.id);
  const dist = [0, 0, 0, 0, 0, 0];
  for (const r of db.all("SELECT rating, COUNT(*) AS n FROM reviews WHERE product_id = ? AND status = 'approved' GROUP BY rating", p.id)) dist[r.rating] = r.n;
  const myReview = req.user ? db.get('SELECT * FROM reviews WHERE product_id = ? AND user_id = ?', p.id, req.user.id) : null;
  const { L } = req.i18n;
  // Related: same category, then the parent category, then overall best sellers.
  let related = catalog.listProducts({ lang, categoryId: p.categoryId, excludeIds: [p.id], sort: 'popular', limit: 10 });
  const fill = (opts) => {
    if (related.length >= 6) return;
    related = related.concat(catalog.listProducts({ lang, ...opts, excludeIds: [p.id, ...related.map((r) => r.id)], sort: 'popular', limit: 10 - related.length }));
  };
  if (p.category && p.category.parent_id) fill({ categoryId: p.category.parent_id });
  fill({});
  res.page('shop/product', {
    title: p.name,
    p,
    reviews,
    dist,
    myReview,
    canReview: !!req.user && req.user.role === 'customer' && !myReview,
    related,
    catPath: p.category ? catalog.categoryPath(p.category.id) : [],
    metaDescription: L(p.raw, 'short_desc') || String(L(p.raw, 'description')).slice(0, 160),
    ogImage: p.images[0],
    ogType: 'product',
  });
});

router.post('/p/:slug/review', auth.requireLogin, formLimiter, (req, res, next) => {
  const { tt } = req.i18n;
  const product = db.get("SELECT id, slug FROM products WHERE slug = ? AND status = 'active'", req.params.slug);
  if (!product) return next();
  const backTo = `/p/${product.slug}#reviews`;
  if (req.user.role !== 'customer') {
    res.flash('error', tt('Only customer accounts can write reviews.', 'শুধুমাত্র কাস্টমার অ্যাকাউন্ট রিভিউ দিতে পারবে।'));
    return res.redirect(backTo);
  }
  const rating = h.int(req.body.rating, 0);
  const comment = h.str(req.body.comment, 1500);
  if (rating < 1 || rating > 5) {
    res.flash('error', tt('Please choose a star rating.', 'স্টার রেটিং নির্বাচন করুন।'));
    return res.redirect(backTo);
  }
  if (db.get('SELECT id FROM reviews WHERE product_id = ? AND user_id = ?', product.id, req.user.id)) {
    res.flash('info', tt('You have already reviewed this product.', 'আপনি ইতিমধ্যে এই পণ্যের রিভিউ দিয়েছেন।'));
    return res.redirect(backTo);
  }
  const verified = !!db.get(
    "SELECT 1 FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.user_id = ? AND oi.product_id = ? AND o.status = 'delivered' LIMIT 1",
    req.user.id, product.id,
  );
  const status = settings.getBool('reviews_auto_approve') ? 'approved' : 'pending';
  db.run(
    'INSERT INTO reviews (product_id, user_id, author_name, rating, comment, is_verified, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
    product.id, req.user.id, req.user.name, rating, comment || null, verified ? 1 : 0, status,
  );
  if (status === 'approved') catalog.refreshRating(product.id);
  res.flash('success', status === 'approved'
    ? tt('Thank you for your review!', 'রিভিউ দেওয়ার জন্য ধন্যবাদ!')
    : tt('Thank you! Your review will appear after a quick check.', 'ধন্যবাদ! যাচাইয়ের পর আপনার রিভিউ প্রকাশিত হবে।'));
  res.redirect(backTo);
});

/* ------------------------------ CMS & contact ---------------------------- */
router.get('/page/:slug', (req, res, next) => {
  const page = db.get('SELECT * FROM pages WHERE slug = ? AND is_active = 1', req.params.slug);
  if (!page) return next();
  res.page('shop/page', { title: req.i18n.L(page, 'title'), page });
});

router.get('/contact', (req, res) => res.page('shop/contact', { title: req.i18n.tt('Contact us', 'যোগাযোগ'), form: {} }));

router.post('/contact', formLimiter, (req, res) => {
  const { tt } = req.i18n;
  const form = { name: h.str(req.body.name, 80), contact: h.str(req.body.contact, 120), message: h.str(req.body.message, 2000) };
  if (!form.name || !form.contact || form.message.length < 5) {
    res.status(422);
    return res.page('shop/contact', { title: tt('Contact us', 'যোগাযোগ'), form, error: tt('Please fill in your name, phone/email and message.', 'আপনার নাম, ফোন/ইমেইল এবং বার্তা লিখুন।') });
  }
  db.run('INSERT INTO contact_messages (name, contact, message) VALUES (?, ?, ?)', form.name, form.contact, form.message);
  res.flash('success', tt('Thanks! We received your message and will reply soon.', 'ধন্যবাদ! আপনার বার্তা পেয়েছি, শিগগিরই উত্তর দেব।'));
  res.redirect('/contact');
});

/* ------------------------------- Tracking -------------------------------- */
router.get('/track', (req, res) => {
  const number = h.str(req.query.order, 40).toUpperCase();
  const phone = h.normalizePhone(req.query.phone);
  let order = null;
  let notFound = false;
  if (number && req.query.phone !== undefined) {
    const row = db.get('SELECT id FROM orders WHERE order_number = ? AND customer_phone = ?', number, phone || '-');
    if (row) order = orders.orderWithItems(row.id);
    else notFound = true;
  } else if (number) {
    const row = db.get('SELECT id FROM orders WHERE order_number = ?', number);
    if (row) {
      const o = db.get('SELECT * FROM orders WHERE id = ?', row.id);
      if (orders.canView(req, o)) order = orders.orderWithItems(row.id);
    }
  }
  res.page('shop/track', { title: req.i18n.tt('Track your order', 'অর্ডার ট্র্যাক করুন'), order, notFound, number, phone: req.query.phone || '' });
});

/* ------------------------------- Newsletter ------------------------------ */
router.post('/newsletter', formLimiter, (req, res) => {
  const { tt } = req.i18n;
  const email = h.str(req.body.email, 120).toLowerCase();
  let ok = h.isEmail(email);
  let message = tt('Please enter a valid email address.', 'সঠিক ইমেইল ঠিকানা দিন।');
  if (ok) {
    db.run('INSERT OR IGNORE INTO newsletter_subscribers (email) VALUES (?)', email);
    message = tt('Thank you for subscribing! 💖', 'সাবস্ক্রাইব করার জন্য ধন্যবাদ! 💖');
  }
  if (h.wantsJson(req)) return res.status(ok ? 200 : 422).json({ ok, message });
  res.flash(ok ? 'success' : 'error', message);
  res.redirect(h.back(req, '/') + '#newsletter');
});

/* ------------------------------ SEO helpers ------------------------------ */
router.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(`User-agent: *\nDisallow: /admin\nDisallow: /seller\nDisallow: /account\nDisallow: /cart\nDisallow: /checkout\nDisallow: /orders\nDisallow: /payment\nSitemap: ${config.baseUrl}/sitemap.xml\n`);
});

router.get('/sitemap.xml', (req, res) => {
  const urls = ['/', '/shop', '/new-arrivals', '/best-sellers', '/offers', '/flash-sale', '/contact', '/track'];
  for (const c of db.all('SELECT slug FROM categories WHERE is_active = 1')) urls.push('/category/' + c.slug);
  for (const p of db.all("SELECT slug FROM products WHERE status = 'active'")) urls.push('/p/' + p.slug);
  for (const p of db.all('SELECT slug FROM pages WHERE is_active = 1')) urls.push('/page/' + p.slug);
  for (const s of db.all("SELECT shop_slug FROM seller_profiles WHERE status = 'active'")) urls.push('/store/' + s.shop_slug);
  const body = urls.map((u) => `<url><loc>${h.escapeHtml(config.baseUrl + u)}</loc></url>`).join('');
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`);
});

module.exports = router;
