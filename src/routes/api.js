'use strict';
/** Small JSON endpoints used by the storefront JavaScript. */
const express = require('express');
const db = require('../db');
const h = require('../lib/helpers');
const auth = require('../lib/auth');
const catalog = require('../lib/catalog');

const router = express.Router();

router.get('/search-suggest', (req, res) => {
  const q = h.str(req.query.q, 60);
  if (q.length < 2) return res.json({ ok: true, items: [], categories: [] });
  const items = catalog.listProducts({ lang: req.lang, q, sort: 'popular', limit: 6 }).map((p) => ({
    name: p.name, url: p.url, image: p.image, price: req.i18n.money(p.price),
  }));
  const like = '%' + h.escapeLike(q) + '%';
  const categories = db.all(
    "SELECT slug, name_bn, name_en FROM categories WHERE is_active = 1 AND (name_en LIKE ? ESCAPE '\\' OR name_bn LIKE ? ESCAPE '\\') LIMIT 4",
    like, like,
  ).map((c) => ({ name: req.i18n.L(c, 'name'), url: '/category/' + c.slug }));
  res.json({ ok: true, items, categories });
});

router.post('/wishlist/toggle', auth.requireLogin, (req, res) => {
  const { tt } = req.i18n;
  const productId = h.int(req.body.product_id, 0);
  const product = db.get("SELECT id, slug FROM products WHERE id = ? AND status = 'active'", productId);
  if (!product) return res.status(404).json({ ok: false, message: tt('Product not found.', 'পণ্যটি পাওয়া যায়নি।') });
  const exists = db.get('SELECT 1 FROM wishlist WHERE user_id = ? AND product_id = ?', req.user.id, productId);
  if (exists) db.run('DELETE FROM wishlist WHERE user_id = ? AND product_id = ?', req.user.id, productId);
  else db.run('INSERT INTO wishlist (user_id, product_id) VALUES (?, ?)', req.user.id, productId);
  const count = db.value('SELECT COUNT(*) FROM wishlist WHERE user_id = ?', req.user.id);
  const message = exists ? tt('Removed from wishlist', 'উইশলিস্ট থেকে সরানো হয়েছে') : tt('Saved to your wishlist ♥', 'উইশলিস্টে যোগ হয়েছে ♥');
  if (h.wantsJson(req)) return res.json({ ok: true, active: !exists, count, message });
  res.flash('success', message);
  res.redirect(h.back(req, '/account/wishlist'));
});

module.exports = router;
