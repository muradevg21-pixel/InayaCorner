'use strict';
/**
 * Admin: reviews, CMS pages, website content & support info, contact messages,
 * plus Owner-only website settings and the audit log.
 */
const express = require('express');
const db = require('../../db');
const h = require('../../lib/helpers');
const auth = require('../../lib/auth');
const catalog = require('../../lib/catalog');
const settings = require('../../lib/settings');
const payments = require('../../lib/payments');
const mailer = require('../../lib/mailer');
const demo = require('../../lib/demo');
const { upload, filesOf, deleteUpload } = require('../../lib/upload');

const router = express.Router();
const D = 'layouts/dashboard';
const canReviews = auth.requirePerm('reviews');
const canContent = auth.requirePerm('content');

/* --------------------------------- Reviews -------------------------------- */
router.get('/reviews', canReviews, (req, res) => {
  const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : '';
  const where = status ? 'WHERE r.status = ?' : '';
  const total = db.value(`SELECT COUNT(*) FROM reviews r ${where}`, ...(status ? [status] : []));
  const pg = h.paginate(total, h.int(req.query.page, 1), 30);
  const list = db.all(
    `SELECT r.*, p.name_en, p.name_bn, p.slug FROM reviews r JOIN products p ON p.id = r.product_id ${where}
     ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.id DESC LIMIT ? OFFSET ?`,
    ...(status ? [status] : []), pg.perPage, pg.offset,
  );
  res.page('admin/reviews', { title: req.i18n.tt('Reviews', 'রিভিউ'), section: 'reviews', list, pg, status }, D);
});

router.post('/reviews/:id', canReviews, (req, res) => {
  const r = db.get('SELECT * FROM reviews WHERE id = ?', h.int(req.params.id, 0));
  if (r) {
    const action = req.body.action;
    if (action === 'approve') db.run("UPDATE reviews SET status = 'approved' WHERE id = ?", r.id);
    else if (action === 'reject') db.run("UPDATE reviews SET status = 'rejected', is_featured = 0 WHERE id = ?", r.id);
    else if (action === 'feature') db.run("UPDATE reviews SET is_featured = 1 - is_featured, status = 'approved' WHERE id = ?", r.id);
    else if (action === 'delete') db.run('DELETE FROM reviews WHERE id = ?', r.id);
    catalog.refreshRating(r.product_id);
    auth.audit(req, 'review.' + action, 'review', r.id);
  }
  res.redirect(h.back(req, '/admin/reviews'));
});

/* ---------------------------------- Pages --------------------------------- */
router.get('/pages', canContent, (req, res) => {
  res.page('admin/pages', { title: req.i18n.tt('Pages', 'পেজ'), section: 'pages', list: db.all('SELECT * FROM pages ORDER BY sort_order, id') }, D);
});

function pageForm(req, res, { pg, errors = [], status = 200 }) {
  res.status(status);
  res.page('admin/page-form', { title: pg.id ? req.i18n.tt('Edit page', 'পেজ সম্পাদনা') : req.i18n.tt('Add page', 'পেজ যোগ করুন'), section: 'pages', pg, errors }, D);
}

function parsePage(req) {
  const b = req.body;
  const p = {
    slug: h.str(b.slug, 80), title_bn: h.str(b.title_bn, 150), title_en: h.str(b.title_en, 150),
    content_bn: h.str(b.content_bn, 30000), content_en: h.str(b.content_en, 30000),
    is_active: h.checkbox(b.is_active), show_in_footer: h.checkbox(b.show_in_footer), sort_order: h.int(b.sort_order, 0),
  };
  const errors = [];
  if (!p.title_bn || !p.title_en) errors.push(req.i18n.tt('Title is required in both languages.', 'দুই ভাষাতেই শিরোনাম দিন।'));
  return { p, errors };
}

router.get('/pages/new', canContent, (req, res) => pageForm(req, res, { pg: { id: 0, is_active: 1, show_in_footer: 1, sort_order: 0 } }));

router.post('/pages', canContent, (req, res) => {
  const { p, errors } = parsePage(req);
  if (errors.length) return pageForm(req, res, { pg: { id: 0, ...p }, errors, status: 422 });
  p.slug = h.uniqueSlug(db, 'pages', p.slug || p.title_en);
  const keys = Object.keys(p);
  const r = db.run(`INSERT INTO pages (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...Object.values(p));
  auth.audit(req, 'page.create', 'page', r.lastInsertRowid);
  res.flash('success', req.i18n.tt('Page created.', 'পেজ তৈরি হয়েছে।'));
  res.redirect('/admin/pages');
});

router.get('/pages/:id/edit', canContent, (req, res, next) => {
  const pg = db.get('SELECT * FROM pages WHERE id = ?', h.int(req.params.id, 0));
  if (!pg) return next();
  pageForm(req, res, { pg });
});

router.post('/pages/:id', canContent, (req, res, next) => {
  const existing = db.get('SELECT * FROM pages WHERE id = ?', h.int(req.params.id, 0));
  if (!existing) return next();
  const { p, errors } = parsePage(req);
  if (errors.length) return pageForm(req, res, { pg: { ...existing, ...p }, errors, status: 422 });
  p.slug = h.uniqueSlug(db, 'pages', p.slug || existing.slug, existing.id);
  db.run(`UPDATE pages SET ${Object.keys(p).map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`, ...Object.values(p), existing.id);
  auth.audit(req, 'page.update', 'page', existing.id);
  res.flash('success', req.i18n.tt('Page updated.', 'পেজ আপডেট হয়েছে।'));
  res.redirect('/admin/pages');
});

router.post('/pages/:id/delete', canContent, (req, res) => {
  db.run('DELETE FROM pages WHERE id = ?', h.int(req.params.id, 0));
  auth.audit(req, 'page.delete', 'page', h.int(req.params.id, 0));
  res.flash('info', req.i18n.tt('Page deleted.', 'পেজ মুছে ফেলা হয়েছে।'));
  res.redirect('/admin/pages');
});

/* ------------------------ Website content & support ----------------------- */
const CONTENT_KEYS = [
  'tagline_bn', 'tagline_en', 'announcement_bn', 'announcement_en',
  'phone', 'whatsapp', 'email', 'facebook_url', 'messenger_url', 'address_bn', 'address_en', 'support_hours_bn', 'support_hours_en',
  'footer_about_bn', 'footer_about_en', 'brand_story_title_bn', 'brand_story_title_en', 'brand_story_text_bn', 'brand_story_text_en',
  'newsletter_title_bn', 'newsletter_title_en', 'newsletter_text_bn', 'newsletter_text_en', 'meta_description_bn', 'meta_description_en',
];

router.get('/content', canContent, (req, res) => {
  res.page('admin/content', { title: req.i18n.tt('Website content & support', 'ওয়েবসাইট কনটেন্ট ও সাপোর্ট'), section: 'content', values: settings.all() }, D);
});

router.post('/content', canContent, (req, res) => {
  const values = {};
  for (const k of CONTENT_KEYS) {
    let v = h.str(req.body[k], 2000);
    if ((k === 'facebook_url' || k === 'messenger_url') && v && !/^https:\/\//i.test(v)) v = '';
    if (k === 'email' && v && !h.isEmail(v)) continue;
    values[k] = v;
  }
  settings.set(values);
  auth.audit(req, 'content.update', 'settings', null, Object.keys(values).join(','));
  res.flash('success', req.i18n.tt('Website content saved.', 'ওয়েবসাইট কনটেন্ট সংরক্ষিত হয়েছে।'));
  res.redirect('/admin/content');
});

/* --------------------------------- Messages ------------------------------- */
router.get('/messages', canContent, (req, res) => {
  const list = db.all('SELECT * FROM contact_messages ORDER BY id DESC LIMIT 300');
  res.page('admin/messages', { title: req.i18n.tt('Customer messages', 'কাস্টমারের বার্তা'), section: 'messages', list }, D);
});

router.post('/messages/:id', canContent, (req, res) => {
  const id = h.int(req.params.id, 0);
  if (req.body.action === 'delete') db.run('DELETE FROM contact_messages WHERE id = ?', id);
  else db.run('UPDATE contact_messages SET is_read = 1 - is_read WHERE id = ?', id);
  res.redirect('/admin/messages');
});

/* ---------------------------- Settings (Owner) ---------------------------- */
router.get('/settings', auth.requireOwner, (req, res) => {
  res.page('admin/settings', {
    title: req.i18n.tt('Website settings', 'ওয়েবসাইট সেটিংস'),
    section: 'settings',
    values: settings.all(),
    payment: payments.status(),
    smtp: mailer.configured(),
    hasDemo: demo.hasDemoData(),
  }, D);
});

router.post('/settings/remove-demo', auth.requireOwner, (req, res) => {
  const summary = demo.removeDemoData();
  auth.audit(req, 'demo.remove', 'settings', null, summary);
  res.flash('success', req.i18n.tt(
    `Demo data removed (${summary.products} products, ${summary.orders} orders, ${summary.users} accounts).`,
    `ডেমো ডেটা মুছে ফেলা হয়েছে (${summary.products}টি পণ্য, ${summary.orders}টি অর্ডার, ${summary.users}টি অ্যাকাউন্ট)।`,
  ));
  res.redirect('/admin/settings');
});

router.post('/settings', auth.requireOwner, upload('site', [{ name: 'logo_file', maxCount: 1 }, { name: 'logo_light_file', maxCount: 1 }]), (req, res) => {
  const b = req.body;
  const v = {};
  v.site_name = h.str(b.site_name, 60) || 'InayaCorner';
  v.default_lang = b.default_lang === 'en' ? 'en' : 'bn';
  for (const k of ['shipping_local', 'shipping_dhaka', 'shipping_outside', 'free_shipping_min', 'low_stock_threshold', 'points_per_100', 'point_value', 'max_points_percent', 'signup_bonus_points']) {
    v[k] = String(Math.max(0, h.float(b[k], 0)));
  }
  v.max_points_percent = String(Math.min(100, Number(v.max_points_percent)));
  for (const k of ['cod_enabled', 'allow_guest_checkout', 'seller_product_approval', 'reviews_auto_approve']) v[k] = String(h.checkbox(b[k]));
  for (const k of ['manual_bkash_number', 'manual_nagad_number', 'manual_rocket_number']) {
    const raw = h.str(b[k], 20);
    v[k] = raw ? h.normalizePhone(raw) || '' : '';
  }
  v.facebook_pixel_id = /^\d{5,20}$/.test(h.str(b.facebook_pixel_id, 30)) ? h.str(b.facebook_pixel_id, 30) : '';
  v.ga_measurement_id = /^G-[A-Z0-9]{4,15}$/i.test(h.str(b.ga_measurement_id, 30)) ? h.str(b.ga_measurement_id, 30).toUpperCase() : '';
  const logo = filesOf(req, 'logo_file')[0];
  const logoLight = filesOf(req, 'logo_light_file')[0];
  const old = settings.all();
  if (logo) { deleteUpload(old.logo); v.logo = logo; }
  if (logoLight) { deleteUpload(old.logo_light); v.logo_light = logoLight; }
  if (b.reset_logo === '1') { deleteUpload(old.logo); deleteUpload(old.logo_light); v.logo = settings.DEFAULTS.logo; v.logo_light = settings.DEFAULTS.logo_light; }
  settings.set(v);
  auth.audit(req, 'settings.update', 'settings', null, v);
  res.flash('success', req.i18n.tt('Settings saved.', 'সেটিংস সংরক্ষিত হয়েছে।'));
  res.redirect('/admin/settings');
});

router.get('/audit', auth.requireOwner, (req, res) => {
  const total = db.value('SELECT COUNT(*) FROM audit_log');
  const pg = h.paginate(total, h.int(req.query.page, 1), 50);
  const list = db.all(
    'SELECT a.*, u.name, u.role FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT ? OFFSET ?',
    pg.perPage, pg.offset,
  );
  res.page('admin/audit', { title: req.i18n.tt('Activity log', 'কার্যক্রম লগ'), section: 'audit', list, pg }, D);
});

module.exports = router;
