'use strict';
/** Admin: homepage banners, coupons, flash sales and newsletter subscribers. */
const express = require('express');
const db = require('../../db');
const h = require('../../lib/helpers');
const auth = require('../../lib/auth');
const { upload, filesOf, deleteUpload } = require('../../lib/upload');

const router = express.Router();
const D = 'layouts/dashboard';
const canBanners = auth.requirePerm('banners');
const canMarketing = auth.requirePerm('marketing');

const safeLink = (v) => {
  const s = h.str(v, 300);
  return /^(\/(?!\/)|https?:\/\/)/i.test(s) ? s : '';
};

/* --------------------------------- Banners -------------------------------- */
router.get('/banners', canBanners, (req, res) => {
  const list = db.all("SELECT * FROM banners ORDER BY CASE position WHEN 'hero' THEN 0 ELSE 1 END, sort_order, id");
  res.page('admin/banners', { title: req.i18n.tt('Homepage banners', 'হোমপেজ ব্যানার'), section: 'banners', list }, D);
});

function bannerForm(req, res, { banner, errors = [], status = 200 }) {
  res.status(status);
  res.page('admin/banner-form', { title: banner.id ? req.i18n.tt('Edit banner', 'ব্যানার সম্পাদনা') : req.i18n.tt('Add banner', 'ব্যানার যোগ করুন'), section: 'banners', banner, errors }, D);
}

function parseBanner(b) {
  return {
    position: b.position === 'promo' ? 'promo' : 'hero',
    title_bn: h.str(b.title_bn, 120), title_en: h.str(b.title_en, 120),
    subtitle_bn: h.str(b.subtitle_bn, 250), subtitle_en: h.str(b.subtitle_en, 250),
    button_bn: h.str(b.button_bn, 40), button_en: h.str(b.button_en, 40),
    link: safeLink(b.link), theme: b.theme === 'light' ? 'light' : 'dark',
    is_active: h.checkbox(b.is_active),
  };
}

const bannerUpload = upload('banners', [{ name: 'image', maxCount: 1 }]);

router.get('/banners/new', canBanners, (req, res) => bannerForm(req, res, { banner: { id: 0, position: 'hero', theme: 'dark', is_active: 1 } }));

router.post('/banners', canBanners, bannerUpload, (req, res) => {
  const b = parseBanner(req.body);
  const image = filesOf(req, 'image')[0];
  if (!image) return bannerForm(req, res, { banner: { id: 0, ...b }, errors: [req.i18n.tt('Please upload a banner image (recommended 1600×600).', 'ব্যানারের ছবি আপলোড করুন (প্রস্তাবিত ১৬০০×৬০০)।')], status: 422 });
  const order = db.value('SELECT COALESCE(MAX(sort_order), -1) + 1 FROM banners WHERE position = ?', b.position);
  const r = db.run(
    `INSERT INTO banners (position, title_bn, title_en, subtitle_bn, subtitle_en, button_bn, button_en, link, image, theme, sort_order, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    b.position, b.title_bn, b.title_en, b.subtitle_bn, b.subtitle_en, b.button_bn, b.button_en, b.link, image, b.theme, order, b.is_active,
  );
  auth.audit(req, 'banner.create', 'banner', r.lastInsertRowid);
  res.flash('success', req.i18n.tt('Banner added.', 'ব্যানার যোগ হয়েছে।'));
  res.redirect('/admin/banners');
});

router.get('/banners/:id/edit', canBanners, (req, res, next) => {
  const banner = db.get('SELECT * FROM banners WHERE id = ?', h.int(req.params.id, 0));
  if (!banner) return next();
  bannerForm(req, res, { banner });
});

router.post('/banners/:id', canBanners, bannerUpload, (req, res, next) => {
  const existing = db.get('SELECT * FROM banners WHERE id = ?', h.int(req.params.id, 0));
  const image = filesOf(req, 'image')[0];
  if (!existing) { if (image) deleteUpload(image); return next(); }
  const b = parseBanner(req.body);
  if (image) deleteUpload(existing.image);
  db.run(
    `UPDATE banners SET position = ?, title_bn = ?, title_en = ?, subtitle_bn = ?, subtitle_en = ?, button_bn = ?, button_en = ?,
       link = ?, image = COALESCE(?, image), theme = ?, is_active = ? WHERE id = ?`,
    b.position, b.title_bn, b.title_en, b.subtitle_bn, b.subtitle_en, b.button_bn, b.button_en, b.link, image || null, b.theme, b.is_active, existing.id,
  );
  auth.audit(req, 'banner.update', 'banner', existing.id);
  res.flash('success', req.i18n.tt('Banner updated.', 'ব্যানার আপডেট হয়েছে।'));
  res.redirect('/admin/banners');
});

router.post('/banners/:id/toggle', canBanners, (req, res) => {
  db.run('UPDATE banners SET is_active = 1 - is_active WHERE id = ?', h.int(req.params.id, 0));
  res.redirect('/admin/banners');
});

router.post('/banners/:id/move', canBanners, (req, res) => {
  const b = db.get('SELECT * FROM banners WHERE id = ?', h.int(req.params.id, 0));
  if (b) {
    const list = db.all('SELECT id FROM banners WHERE position = ? ORDER BY sort_order, id', b.position);
    const i = list.findIndex((x) => x.id === b.id);
    const j = req.body.dir === 'up' ? i - 1 : i + 1;
    if (j >= 0 && j < list.length) {
      [list[i], list[j]] = [list[j], list[i]];
      db.tx(() => list.forEach((x, idx) => db.run('UPDATE banners SET sort_order = ? WHERE id = ?', idx, x.id)));
    }
  }
  res.redirect('/admin/banners');
});

router.post('/banners/:id/delete', canBanners, (req, res) => {
  const b = db.get('SELECT * FROM banners WHERE id = ?', h.int(req.params.id, 0));
  if (b) {
    db.run('DELETE FROM banners WHERE id = ?', b.id);
    deleteUpload(b.image);
    auth.audit(req, 'banner.delete', 'banner', b.id);
    res.flash('info', req.i18n.tt('Banner deleted.', 'ব্যানার মুছে ফেলা হয়েছে।'));
  }
  res.redirect('/admin/banners');
});

/* --------------------------------- Coupons -------------------------------- */
router.get('/coupons', canMarketing, (req, res) => {
  const list = db.all('SELECT * FROM coupons ORDER BY id DESC');
  res.page('admin/coupons', { title: req.i18n.tt('Coupons', 'কুপন'), section: 'coupons', list, now: h.sqlNow() }, D);
});

function couponForm(req, res, { coupon, errors = [], status = 200 }) {
  res.status(status);
  res.page('admin/coupon-form', { title: coupon.id ? req.i18n.tt('Edit coupon', 'কুপন সম্পাদনা') : req.i18n.tt('Create coupon', 'কুপন তৈরি'), section: 'coupons', coupon, errors }, D);
}

function parseCoupon(req, id = 0) {
  const { tt } = req.i18n;
  const b = req.body;
  const c = {
    code: h.str(b.code, 30).toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
    description_bn: h.str(b.description_bn, 200), description_en: h.str(b.description_en, 200),
    type: b.type === 'fixed' ? 'fixed' : 'percent',
    value: h.float(b.value, 0), min_order: Math.max(0, h.float(b.min_order, 0)),
    max_discount: b.max_discount ? Math.max(0, h.float(b.max_discount, 0)) || null : null,
    usage_limit: b.usage_limit ? Math.max(1, h.int(b.usage_limit, 1)) : null,
    per_user_limit: b.per_user_limit ? Math.max(1, h.int(b.per_user_limit, 1)) : null,
    starts_at: h.dhakaInputToUtc(b.starts_at), ends_at: h.dhakaInputToUtc(b.ends_at),
    is_active: h.checkbox(b.is_active),
  };
  const errors = [];
  if (c.code.length < 3) errors.push(tt('Code must be at least 3 letters/numbers.', 'কোড কমপক্ষে ৩ অক্ষর/সংখ্যার হতে হবে।'));
  if (!(c.value > 0) || (c.type === 'percent' && c.value > 90)) errors.push(tt('Enter a valid discount value (percent up to 90).', 'সঠিক ছাড়ের পরিমাণ দিন (শতাংশ সর্বোচ্চ ৯০)।'));
  if (c.starts_at && c.ends_at && c.ends_at <= c.starts_at) errors.push(tt('End time must be after start time.', 'শেষের সময় শুরুর পরে হতে হবে।'));
  if (c.code && db.get('SELECT id FROM coupons WHERE code = ? AND id != ?', c.code, id)) errors.push(tt('This code already exists.', 'এই কোডটি ইতিমধ্যে আছে।'));
  return { c, errors };
}

router.get('/coupons/new', canMarketing, (req, res) => couponForm(req, res, { coupon: { id: 0, type: 'percent', is_active: 1, min_order: 0 } }));

router.post('/coupons', canMarketing, (req, res) => {
  const { c, errors } = parseCoupon(req);
  if (errors.length) return couponForm(req, res, { coupon: { id: 0, ...c }, errors, status: 422 });
  const keys = Object.keys(c);
  const r = db.run(`INSERT INTO coupons (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...Object.values(c));
  auth.audit(req, 'coupon.create', 'coupon', r.lastInsertRowid, c.code);
  res.flash('success', req.i18n.tt('Coupon created.', 'কুপন তৈরি হয়েছে।'));
  res.redirect('/admin/coupons');
});

router.get('/coupons/:id/edit', canMarketing, (req, res, next) => {
  const coupon = db.get('SELECT * FROM coupons WHERE id = ?', h.int(req.params.id, 0));
  if (!coupon) return next();
  couponForm(req, res, { coupon });
});

router.post('/coupons/:id', canMarketing, (req, res, next) => {
  const existing = db.get('SELECT * FROM coupons WHERE id = ?', h.int(req.params.id, 0));
  if (!existing) return next();
  const { c, errors } = parseCoupon(req, existing.id);
  if (errors.length) return couponForm(req, res, { coupon: { ...existing, ...c }, errors, status: 422 });
  db.run(`UPDATE coupons SET ${Object.keys(c).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...Object.values(c), existing.id);
  auth.audit(req, 'coupon.update', 'coupon', existing.id, c.code);
  res.flash('success', req.i18n.tt('Coupon updated.', 'কুপন আপডেট হয়েছে।'));
  res.redirect('/admin/coupons');
});

router.post('/coupons/:id/delete', canMarketing, (req, res) => {
  const id = h.int(req.params.id, 0);
  if (db.get('SELECT 1 FROM coupon_usages WHERE coupon_id = ? LIMIT 1', id)) {
    db.run('UPDATE coupons SET is_active = 0 WHERE id = ?', id);
    res.flash('info', req.i18n.tt('This coupon was used in orders, so it was deactivated instead.', 'এই কুপনটি অর্ডারে ব্যবহৃত হওয়ায় এটি নিষ্ক্রিয় করা হয়েছে।'));
  } else {
    db.run('DELETE FROM coupons WHERE id = ?', id);
    res.flash('info', req.i18n.tt('Coupon deleted.', 'কুপন মুছে ফেলা হয়েছে।'));
  }
  auth.audit(req, 'coupon.delete', 'coupon', id);
  res.redirect('/admin/coupons');
});

/* ------------------------------- Flash sales ------------------------------ */
router.get('/flash-sales', canMarketing, (req, res) => {
  const list = db.all('SELECT fs.*, (SELECT COUNT(*) FROM flash_sale_items fi WHERE fi.flash_sale_id = fs.id) AS items FROM flash_sales fs ORDER BY fs.starts_at DESC');
  res.page('admin/flash-sales', { title: req.i18n.tt('Flash sales', 'ফ্ল্যাশ সেল'), section: 'flash', list, now: h.sqlNow() }, D);
});

function flashForm(req, res, { sale, errors = [], status = 200 }) {
  res.status(status);
  const items = sale.id
    ? db.all('SELECT fi.*, p.name_en, p.name_bn, p.price FROM flash_sale_items fi JOIN products p ON p.id = fi.product_id WHERE fi.flash_sale_id = ? ORDER BY fi.id', sale.id)
    : [];
  const products = db.all("SELECT id, name_en, name_bn, price FROM products WHERE status = 'active' ORDER BY name_en");
  res.page('admin/flash-sale-form', { title: sale.id ? req.i18n.tt('Edit flash sale', 'ফ্ল্যাশ সেল সম্পাদনা') : req.i18n.tt('Create flash sale', 'ফ্ল্যাশ সেল তৈরি'), section: 'flash', sale, items, products, errors }, D);
}

function parseFlash(req) {
  const { tt } = req.i18n;
  const s = {
    title_bn: h.str(req.body.title_bn, 120), title_en: h.str(req.body.title_en, 120),
    starts_at: h.dhakaInputToUtc(req.body.starts_at), ends_at: h.dhakaInputToUtc(req.body.ends_at),
    is_active: h.checkbox(req.body.is_active),
  };
  const errors = [];
  if (!s.title_bn || !s.title_en) errors.push(tt('Title is required in both languages.', 'দুই ভাষাতেই শিরোনাম দিন।'));
  if (!s.starts_at || !s.ends_at || s.ends_at <= s.starts_at) errors.push(tt('Please set a valid start and end time.', 'সঠিক শুরু ও শেষের সময় দিন।'));
  return { s, errors };
}

router.get('/flash-sales/new', canMarketing, (req, res) => {
  const start = new Date();
  const end = new Date(Date.now() + 3 * 86400000);
  flashForm(req, res, { sale: { id: 0, is_active: 1, starts_at: h.sqlDate(start), ends_at: h.sqlDate(end) } });
});

router.post('/flash-sales', canMarketing, (req, res) => {
  const { s, errors } = parseFlash(req);
  if (errors.length) return flashForm(req, res, { sale: { id: 0, ...s }, errors, status: 422 });
  const r = db.run('INSERT INTO flash_sales (title_bn, title_en, starts_at, ends_at, is_active) VALUES (?, ?, ?, ?, ?)', s.title_bn, s.title_en, s.starts_at, s.ends_at, s.is_active);
  auth.audit(req, 'flash.create', 'flash_sale', r.lastInsertRowid);
  res.flash('success', req.i18n.tt('Flash sale created — now add products.', 'ফ্ল্যাশ সেল তৈরি হয়েছে — এখন পণ্য যোগ করুন।'));
  res.redirect(`/admin/flash-sales/${r.lastInsertRowid}/edit`);
});

router.get('/flash-sales/:id/edit', canMarketing, (req, res, next) => {
  const sale = db.get('SELECT * FROM flash_sales WHERE id = ?', h.int(req.params.id, 0));
  if (!sale) return next();
  flashForm(req, res, { sale });
});

router.post('/flash-sales/:id', canMarketing, (req, res, next) => {
  const sale = db.get('SELECT * FROM flash_sales WHERE id = ?', h.int(req.params.id, 0));
  if (!sale) return next();
  const { s, errors } = parseFlash(req);
  if (errors.length) return flashForm(req, res, { sale: { ...sale, ...s }, errors, status: 422 });
  db.run('UPDATE flash_sales SET title_bn = ?, title_en = ?, starts_at = ?, ends_at = ?, is_active = ? WHERE id = ?', s.title_bn, s.title_en, s.starts_at, s.ends_at, s.is_active, sale.id);
  auth.audit(req, 'flash.update', 'flash_sale', sale.id);
  res.flash('success', req.i18n.tt('Flash sale updated.', 'ফ্ল্যাশ সেল আপডেট হয়েছে।'));
  res.redirect(`/admin/flash-sales/${sale.id}/edit`);
});

router.post('/flash-sales/:id/items', canMarketing, (req, res) => {
  const { tt } = req.i18n;
  const saleId = h.int(req.params.id, 0);
  const productId = h.int(req.body.product_id, 0);
  const pct = h.float(req.body.discount_percent, 0);
  const limit = req.body.quantity_limit ? Math.max(1, h.int(req.body.quantity_limit, 1)) : null;
  if (!db.get('SELECT id FROM flash_sales WHERE id = ?', saleId) || !db.get('SELECT id FROM products WHERE id = ?', productId) || !(pct > 0 && pct < 100)) {
    res.flash('error', tt('Choose a product and a discount between 1 and 99%.', 'একটি পণ্য এবং ১–৯৯% এর মধ্যে ছাড় নির্বাচন করুন।'));
  } else {
    db.run(
      `INSERT INTO flash_sale_items (flash_sale_id, product_id, discount_percent, quantity_limit) VALUES (?, ?, ?, ?)
       ON CONFLICT(flash_sale_id, product_id) DO UPDATE SET discount_percent = excluded.discount_percent, quantity_limit = excluded.quantity_limit`,
      saleId, productId, pct, limit,
    );
    res.flash('success', tt('Product added to the flash sale.', 'পণ্যটি ফ্ল্যাশ সেলে যোগ হয়েছে।'));
  }
  res.redirect(`/admin/flash-sales/${saleId}/edit`);
});

router.post('/flash-sales/:id/items/:itemId/delete', canMarketing, (req, res) => {
  db.run('DELETE FROM flash_sale_items WHERE id = ? AND flash_sale_id = ?', h.int(req.params.itemId, 0), h.int(req.params.id, 0));
  res.redirect(`/admin/flash-sales/${h.int(req.params.id, 0)}/edit`);
});

router.post('/flash-sales/:id/delete', canMarketing, (req, res) => {
  db.run('DELETE FROM flash_sales WHERE id = ?', h.int(req.params.id, 0));
  auth.audit(req, 'flash.delete', 'flash_sale', h.int(req.params.id, 0));
  res.flash('info', req.i18n.tt('Flash sale deleted.', 'ফ্ল্যাশ সেল মুছে ফেলা হয়েছে।'));
  res.redirect('/admin/flash-sales');
});

/* -------------------------------- Newsletter ------------------------------ */
router.get('/newsletter', canMarketing, (req, res) => {
  const list = db.all('SELECT * FROM newsletter_subscribers ORDER BY id DESC LIMIT 1000');
  res.page('admin/newsletter', { title: req.i18n.tt('Newsletter subscribers', 'নিউজলেটার সাবস্ক্রাইবার'), section: 'newsletter', list }, D);
});

router.get('/newsletter/export.csv', canMarketing, (req, res) => {
  const rows = db.all('SELECT email, created_at FROM newsletter_subscribers ORDER BY id');
  auth.audit(req, 'newsletter.export', 'newsletter', null, `${rows.length} rows`);
  res.set('Content-Disposition', 'attachment; filename="inayacorner-subscribers.csv"');
  const esc = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // prevent spreadsheet formula injection
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  res.type('text/csv').send('email,subscribed_at\r\n' + rows.map((r) => `${esc(r.email)},${esc(r.created_at)}`).join('\r\n'));
});

router.post('/newsletter/:id/delete', canMarketing, (req, res) => {
  db.run('DELETE FROM newsletter_subscribers WHERE id = ?', h.int(req.params.id, 0));
  res.redirect('/admin/newsletter');
});

module.exports = router;
