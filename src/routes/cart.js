'use strict';
const express = require('express');
const h = require('../lib/helpers');
const cart = require('../lib/cart');
const catalog = require('../lib/catalog');
const settings = require('../lib/settings');

const router = express.Router();

function message(i18n, r) {
  const { tt } = i18n;
  if (r.ok) return r.limited ? tt('Added — quantity limited to available stock.', 'যোগ হয়েছে — স্টক অনুযায়ী পরিমাণ সীমিত করা হয়েছে।') : tt('Added to your cart 🛍️', 'কার্টে যোগ হয়েছে 🛍️');
  if (r.error === 'choose_variant') return tt('Please choose a size / colour first.', 'আগে সাইজ / কালার নির্বাচন করুন।');
  if (r.error === 'out_of_stock') return tt('Sorry, this item is out of stock.', 'দুঃখিত, পণ্যটি স্টকে নেই।');
  return tt('This product is not available.', 'পণ্যটি পাওয়া যাচ্ছে না।');
}

router.get('/cart', (req, res) => {
  const c = cart.load(req, req.i18n);
  res.page('shop/cart', {
    title: req.i18n.tt('Shopping cart', 'শপিং কার্ট'),
    cart: c,
    freeMin: settings.getNum('free_shipping_min', 0),
    suggestions: c.items.length ? [] : catalog.listProducts({ lang: req.lang, sort: 'popular', limit: 5 }),
    noIndex: true,
  });
});

router.post('/cart/add', (req, res) => {
  const r = cart.add(req, req.body.product_id, req.body.variant_id, req.body.qty);
  const msg = message(req.i18n, r);
  const redirect = r.error === 'choose_variant' && r.row ? `/p/${r.row.slug}` : undefined;
  if (h.wantsJson(req)) {
    return res.status(r.ok ? 200 : 422).json({ ok: r.ok, message: msg, count: cart.count(req), redirect, checkout: r.ok && req.body.buy_now === '1' ? '/checkout' : undefined });
  }
  res.flash(r.ok ? 'success' : 'error', msg);
  if (r.ok && req.body.buy_now === '1') return res.redirect('/checkout');
  res.redirect(redirect || h.back(req, '/cart'));
});

router.post('/cart/update', (req, res) => {
  const r = cart.setQty(req, req.body.product_id, req.body.variant_id, req.body.qty);
  if (h.wantsJson(req)) {
    const c = cart.load(req, req.i18n);
    const line = c.items.find((i) => i.productId === Number(req.body.product_id) && i.variantId === (Number(req.body.variant_id) || 0));
    return res.json({
      ok: r.ok,
      count: c.count,
      quantity: line ? line.qty : 0,
      lineTotal: line ? req.i18n.money(line.lineTotal) : req.i18n.money(0),
      subtotal: req.i18n.money(c.subtotal),
      subtotalRaw: c.subtotal,
    });
  }
  res.redirect('/cart');
});

router.post('/cart/remove', (req, res) => {
  cart.remove(req, req.body.product_id, req.body.variant_id);
  if (h.wantsJson(req)) return res.json({ ok: true, count: cart.count(req) });
  res.flash('info', req.i18n.tt('Item removed from cart.', 'পণ্যটি কার্ট থেকে সরানো হয়েছে।'));
  res.redirect('/cart');
});

router.post('/cart/clear', (req, res) => {
  cart.clear(req);
  res.redirect('/cart');
});

module.exports = router;
