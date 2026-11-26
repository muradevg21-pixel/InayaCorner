'use strict';
/** Checkout, order confirmation/details, payment retry, manual payment submission, customer cancellation. */
const express = require('express');
const db = require('../db');
const h = require('../lib/helpers');
const cart = require('../lib/cart');
const orders = require('../lib/orders');
const payments = require('../lib/payments');
const settings = require('../lib/settings');
const mailer = require('../lib/mailer');
const { DISTRICTS, DISTRICT_SET } = require('../lib/i18n');
const { rateLimit } = require('../lib/security');

const router = express.Router();
const checkoutLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 20, name: 'checkout' });

function guard(req, res) {
  const { tt } = req.i18n;
  if (req.user && req.user.role !== 'customer') {
    res.flash('info', tt('Staff and seller accounts cannot place orders. Please use a customer account.', 'স্টাফ ও সেলার অ্যাকাউন্ট দিয়ে অর্ডার করা যায় না। কাস্টমার অ্যাকাউন্ট ব্যবহার করুন।'));
    res.redirect('/cart');
    return false;
  }
  if (!req.user && !settings.getBool('allow_guest_checkout')) {
    res.redirect('/login?next=/checkout');
    return false;
  }
  return true;
}

function renderCheckout(req, res, { c, form, errors = [], status = 200 }) {
  const addresses = req.user ? db.all('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC', req.user.id) : [];
  let district = form.district;
  if (!district && addresses.length && form.address_id !== 'new') {
    const a = addresses.find((x) => String(x.id) === String(form.address_id)) || addresses[0];
    district = a.district;
  }
  const totals = orders.computeTotals({
    cart: c, district, couponCode: form.coupon, usePoints: form.use_points === '1', user: req.user, phone: h.normalizePhone(form.phone),
  });
  res.status(status);
  res.page('shop/checkout', {
    title: req.i18n.tt('Checkout', 'চেকআউট'),
    cart: c,
    addresses,
    methods: payments.available(),
    totals,
    form,
    errors,
    districts: DISTRICTS,
    shippingRates: { local: settings.getNum('shipping_local'), dhaka: settings.getNum('shipping_dhaka'), outside: settings.getNum('shipping_outside'), freeMin: settings.getNum('free_shipping_min') },
    noIndex: true,
  });
}

router.get('/checkout', (req, res) => {
  if (!guard(req, res)) return;
  const c = cart.load(req, req.i18n);
  if (!c.items.length) {
    res.flash('info', req.i18n.tt('Your cart is empty.', 'আপনার কার্ট খালি।'));
    return res.redirect('/cart');
  }
  const form = { payment_method: 'cod', coupon: h.str(req.query.coupon, 40) };
  if (req.user) Object.assign(form, { name: req.user.name, phone: req.user.phone, email: req.user.email });
  renderCheckout(req, res, { c, form });
});

/** Live totals for the checkout page (district, coupon, points). */
router.post('/checkout/quote', (req, res) => {
  const i18n = req.i18n;
  const c = cart.load(req, i18n);
  let district = req.body.district;
  if (req.user && req.body.address_id && req.body.address_id !== 'new') {
    const a = db.get('SELECT district FROM addresses WHERE id = ? AND user_id = ?', req.body.address_id, req.user.id);
    if (a) district = a.district;
  }
  const t = orders.computeTotals({
    cart: c,
    district: DISTRICT_SET.has(district) ? district : null,
    couponCode: req.body.coupon,
    usePoints: req.body.use_points === '1',
    user: req.user,
    phone: h.normalizePhone(req.body.phone),
  });
  res.json({
    ok: true,
    subtotal: i18n.money(t.subtotal),
    shipping: t.shipping === null ? i18n.tt('Select district', 'জেলা নির্বাচন করুন') : t.shipping === 0 ? i18n.tt('Free', 'ফ্রি') : i18n.money(t.shipping),
    discount: t.discount ? '−' + i18n.money(t.discount) : '',
    points: t.pointsDiscount ? '−' + i18n.money(t.pointsDiscount) : '',
    pointsUsed: t.pointsUsed,
    total: i18n.money(t.total),
    coupon: t.couponResult ? { ok: t.couponResult.ok, message: orders.couponMessage(t.couponResult, i18n) } : null,
  });
});

router.post('/checkout', checkoutLimiter, async (req, res) => {
  if (!guard(req, res)) return;
  const i18n = req.i18n;
  const { tt } = i18n;
  const c = cart.load(req, i18n);
  if (!c.items.length) return res.redirect('/cart');
  if (c.hasIssues) {
    res.flash('error', tt('Some items in your cart changed (stock or availability). Please review your cart.', 'কার্টের কিছু পণ্যের স্টক বা প্রাপ্যতা পরিবর্তিত হয়েছে। কার্টটি দেখে নিন।'));
    return res.redirect('/cart');
  }
  const b = req.body;
  const form = { ...b };
  const errors = [];

  let customer;
  if (req.user && b.address_id && b.address_id !== 'new') {
    const a = db.get('SELECT * FROM addresses WHERE id = ? AND user_id = ?', b.address_id, req.user.id);
    if (!a) errors.push(tt('Please choose a delivery address.', 'ডেলিভারি ঠিকানা নির্বাচন করুন।'));
    else customer = { name: a.full_name, phone: a.phone, district: a.district, area: a.area, address: a.address_line };
  } else {
    customer = {
      name: h.str(b.name, 80),
      phone: h.normalizePhone(b.phone),
      district: DISTRICT_SET.has(b.district) ? b.district : '',
      area: h.str(b.area, 80),
      address: h.str(b.address, 250),
    };
    if (customer.name.length < 2) errors.push(tt('Please enter the recipient’s name.', 'প্রাপকের নাম লিখুন।'));
    if (!customer.phone) errors.push(tt('Please enter a valid mobile number (01XXXXXXXXX).', 'সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)।'));
    if (!customer.district) errors.push(tt('Please select your district.', 'আপনার জেলা নির্বাচন করুন।'));
    if (!customer.area) errors.push(tt('Please enter your area / thana.', 'এলাকা / থানা লিখুন।'));
    if (customer.address.length < 5) errors.push(tt('Please enter your full address.', 'পূর্ণ ঠিকানা লিখুন।'));
  }
  if (customer) {
    const email = h.str(b.email, 120).toLowerCase();
    if (email && !h.isEmail(email)) errors.push(tt('Please enter a valid email address.', 'সঠিক ইমেইল ঠিকানা দিন।'));
    customer.email = (h.isEmail(email) && email) || (req.user && req.user.email) || null;
    customer.note = h.str(b.note, 300);
  }

  const method = payments.resolve(b.payment_method);
  if (!method) errors.push(tt('Please choose a payment method.', 'পেমেন্ট পদ্ধতি নির্বাচন করুন।'));

  let totals = null;
  if (customer && customer.district) {
    totals = orders.computeTotals({ cart: c, district: customer.district, couponCode: b.coupon, usePoints: b.use_points === '1', user: req.user, phone: customer.phone });
    if (b.coupon && totals.couponResult && !totals.couponResult.ok) errors.push(orders.couponMessage(totals.couponResult, i18n));
  }
  if (b.terms !== '1') errors.push(tt('Please accept the terms & conditions.', 'শর্তাবলিতে সম্মতি দিন।'));
  if (errors.length) return renderCheckout(req, res, { c, form, errors, status: 422 });

  if (req.user && b.address_id === 'new' && b.save_address === '1') {
    const hasDefault = db.get('SELECT 1 FROM addresses WHERE user_id = ? AND is_default = 1', req.user.id);
    db.run(
      'INSERT INTO addresses (user_id, label, full_name, phone, district, area, address_line, is_default) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      req.user.id, tt('Home', 'বাসা'), customer.name, customer.phone, customer.district, customer.area, customer.address, hasDefault ? 0 : 1,
    );
  }

  let placed;
  try {
    placed = orders.placeOrder({ user: req.user, cart: c, totals, customer, method: method.method, mode: method.mode, lang: req.lang });
  } catch (err) {
    if (err instanceof orders.OrderError) {
      res.flash('error', orders.orderErrorMessage(err, i18n));
      return res.redirect('/cart');
    }
    throw err;
  }
  cart.clear(req);
  if (!req.user) req.session.guestOrders = [...(req.session.guestOrders || []), placed.orderNumber].slice(-20);

  const order = orders.orderWithItems(placed.id);
  mailer.orderPlaced(order);
  const started = await payments.start(order, method);
  if (started.error) res.flash('error', tt('We could not start the online payment. Your order is saved — you can retry or choose Cash on Delivery below.', 'অনলাইন পেমেন্ট শুরু করা যায়নি। আপনার অর্ডার সংরক্ষিত আছে — নিচে আবার চেষ্টা করুন অথবা ক্যাশ অন ডেলিভারি বেছে নিন।'));
  res.redirect(started.redirect);
});

/* --------------------------- Order page & actions --------------------------- */
function findOrder(req) {
  const row = db.get('SELECT id FROM orders WHERE order_number = ?', String(req.params.number || '').toUpperCase());
  return row ? orders.orderWithItems(row.id) : null;
}

function denyOrder(req, res, next) {
  if (!req.user) return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  return next();
}

router.get('/orders/:number', (req, res, next) => {
  const order = findOrder(req);
  if (!order || !orders.canView(req, order)) return denyOrder(req, res, next);
  const canPay = !['cancelled', 'delivered'].includes(order.status) && ['unpaid', 'failed'].includes(order.payment_status);
  res.page('shop/order', {
    title: req.i18n.tt(`Order ${order.order_number}`, `অর্ডার ${order.order_number}`),
    order,
    placed: req.query.placed === '1',
    manualAccount: order.payment_mode === 'manual' ? settings.get(`manual_${order.payment_method}_number`) : null,
    canPay: canPay && order.payment_method !== 'cod',
    payMethods: payments.available(),
    canCancel: order.status === 'pending' && (req.user ? order.user_id === req.user.id : true),
    noIndex: true,
  });
});

router.post('/orders/:number/pay', checkoutLimiter, async (req, res, next) => {
  const { tt } = req.i18n;
  const order = findOrder(req);
  if (!order || !orders.canView(req, order)) return denyOrder(req, res, next);
  const url = `/orders/${order.order_number}`;
  if (['cancelled', 'delivered'].includes(order.status) || !['unpaid', 'failed'].includes(order.payment_status)) {
    res.flash('info', tt('This order does not need a payment right now.', 'এই অর্ডারের জন্য এখন পেমেন্টের প্রয়োজন নেই।'));
    return res.redirect(url);
  }
  const method = payments.resolve(req.body.payment_method || order.payment_method);
  if (!method) {
    res.flash('error', tt('Please choose a payment method.', 'পেমেন্ট পদ্ধতি নির্বাচন করুন।'));
    return res.redirect(url);
  }
  db.run("UPDATE orders SET payment_method = ?, payment_mode = ?, payment_status = 'unpaid', updated_at = datetime('now') WHERE id = ?", method.method, method.mode, order.id);
  if (method.method !== order.payment_method) {
    db.run('INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES (?, ?, ?, ?)', order.id, order.status, `Payment method changed to ${method.method}`, req.user ? req.user.id : null);
  }
  const fresh = orders.orderWithItems(order.id);
  const started = await payments.start(fresh, method);
  if (method.method === 'cod') res.flash('success', tt('Payment method changed to Cash on Delivery.', 'পেমেন্ট পদ্ধতি ক্যাশ অন ডেলিভারিতে পরিবর্তন করা হয়েছে।'));
  if (started.error) res.flash('error', tt('We could not start the online payment. Please try again or choose Cash on Delivery.', 'অনলাইন পেমেন্ট শুরু করা যায়নি। আবার চেষ্টা করুন অথবা ক্যাশ অন ডেলিভারি বেছে নিন।'));
  res.redirect(started.redirect);
});

router.post('/orders/:number/manual-payment', checkoutLimiter, (req, res, next) => {
  const { tt } = req.i18n;
  const order = findOrder(req);
  if (!order || !orders.canView(req, order)) return denyOrder(req, res, next);
  const url = `/orders/${order.order_number}`;
  const sender = h.normalizePhone(req.body.sender);
  const trx = h.str(req.body.trx_id, 30).toUpperCase();
  if (order.payment_mode !== 'manual' || order.status === 'cancelled' || order.payment_status === 'paid') return res.redirect(url);
  if (!sender || !/^[A-Z0-9]{6,20}$/.test(trx)) {
    res.flash('error', tt('Please enter the sender number and a valid Transaction ID.', 'প্রেরকের নম্বর এবং সঠিক ট্রানজেকশন আইডি লিখুন।'));
    return res.redirect(url);
  }
  if (db.get("SELECT 1 FROM payments WHERE provider = 'manual' AND provider_trx = ? AND order_id != ?", trx, order.id)) {
    res.flash('error', tt('This Transaction ID has already been used.', 'এই ট্রানজেকশন আইডি আগেই ব্যবহার করা হয়েছে।'));
    return res.redirect(url);
  }
  let p = db.get("SELECT * FROM payments WHERE order_id = ? AND provider = 'manual' ORDER BY id DESC LIMIT 1", order.id);
  if (!p) p = orders.createPayment(order, { method: order.payment_method, provider: 'manual', mode: 'manual', tranId: `${order.order_number}-${h.randomCode(4)}` });
  orders.setPaymentStatus(p.id, 'pending', { providerTrx: trx, payerAccount: sender });
  res.flash('success', tt('Thank you! We will verify your payment shortly.', 'ধন্যবাদ! আমরা শিগগিরই আপনার পেমেন্ট যাচাই করব।'));
  res.redirect(url);
});

router.post('/orders/:number/cancel', checkoutLimiter, (req, res, next) => {
  const { tt } = req.i18n;
  const order = findOrder(req);
  if (!order || !orders.canView(req, order)) return denyOrder(req, res, next);
  const isOwnerCustomer = req.user ? order.user_id === req.user.id : true;
  if (!isOwnerCustomer || order.status !== 'pending') {
    res.flash('error', tt('This order can no longer be cancelled online. Please contact support.', 'এই অর্ডারটি আর অনলাইনে বাতিল করা যাবে না। সাপোর্টে যোগাযোগ করুন।'));
    return res.redirect(`/orders/${order.order_number}`);
  }
  const reason = h.str(req.body.reason, 200) || 'No reason given';
  orders.updateStatus(order.id, 'cancelled', { by: req.user ? req.user.id : null, note: `Cancelled by customer: ${reason}` });
  res.flash('success', tt('Your order has been cancelled.', 'আপনার অর্ডারটি বাতিল করা হয়েছে।'));
  res.redirect(`/orders/${order.order_number}`);
});

module.exports = router;
