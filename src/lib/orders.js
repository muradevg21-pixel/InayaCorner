'use strict';
/**
 * Orders: shipping fees, coupons, totals, atomic order placement (stock is re-checked and
 * decremented inside one transaction), status workflow (with restocking on cancellation and
 * loyalty points on delivery) and payment status syncing.
 */
const db = require('../db');
const h = require('./helpers');
const settings = require('./settings');
const loyalty = require('./loyalty');

class OrderError extends Error {
  constructor(code, detail) {
    super(code);
    this.code = code;
    this.detail = detail;
  }
}

/* ------------------------------ Shipping ------------------------------ */
function shippingZone(district) {
  if (district === 'Cumilla') return 'local';
  if (district === 'Dhaka') return 'dhaka';
  return 'outside';
}

function shippingFee(district, subtotal) {
  const freeMin = settings.getNum('free_shipping_min', 0);
  if (freeMin > 0 && subtotal >= freeMin) return 0;
  return settings.getNum('shipping_' + shippingZone(district), 130);
}

/* ------------------------------- Coupons ------------------------------ */
function validateCoupon(code, { subtotal, userId, phone }) {
  code = String(code || '').trim().toUpperCase();
  if (!code) return { ok: false, reason: 'empty' };
  const c = db.get('SELECT * FROM coupons WHERE code = ?', code);
  if (!c || !c.is_active) return { ok: false, reason: 'invalid' };
  const now = h.sqlNow();
  if (c.starts_at && c.starts_at > now) return { ok: false, reason: 'not_started' };
  if (c.ends_at && c.ends_at <= now) return { ok: false, reason: 'expired' };
  if (c.usage_limit && c.used_count >= c.usage_limit) return { ok: false, reason: 'limit' };
  if (c.per_user_limit && (userId || phone)) {
    const used = db.value(
      'SELECT COUNT(*) AS n FROM coupon_usages WHERE coupon_id = ? AND (user_id = ? OR phone = ?)',
      c.id, userId || -1, phone || '-',
    );
    if (used >= c.per_user_limit) return { ok: false, reason: 'user_limit' };
  }
  if (subtotal < c.min_order) return { ok: false, reason: 'min_order', min: c.min_order };
  let discount = c.type === 'percent' ? (subtotal * c.value) / 100 : c.value;
  if (c.max_discount) discount = Math.min(discount, c.max_discount);
  discount = Math.min(Math.round(discount), subtotal);
  return { ok: true, coupon: c, discount };
}

function couponMessage(r, i18n) {
  const { tt, money } = i18n;
  if (r.ok) return tt(`Coupon applied! You save ${money(r.discount)}.`, `কুপন প্রয়োগ হয়েছে! আপনি ${money(r.discount)} সাশ্রয় করছেন।`);
  switch (r.reason) {
    case 'empty': return tt('Please enter a coupon code.', 'কুপন কোড লিখুন।');
    case 'expired': return tt('This coupon has expired.', 'এই কুপনের মেয়াদ শেষ।');
    case 'not_started': return tt('This coupon is not active yet.', 'এই কুপনটি এখনো চালু হয়নি।');
    case 'limit': return tt('This coupon has reached its usage limit.', 'এই কুপনের ব্যবহারের সীমা শেষ।');
    case 'user_limit': return tt('You have already used this coupon.', 'আপনি এই কুপনটি ইতিমধ্যে ব্যবহার করেছেন।');
    case 'min_order': return tt(`Minimum order for this coupon is ${money(r.min)}.`, `এই কুপনের জন্য ন্যূনতম অর্ডার ${money(r.min)}।`);
    default: return tt('Invalid coupon code.', 'কুপন কোডটি সঠিক নয়।');
  }
}

/* -------------------------------- Totals ------------------------------ */
function computeTotals({ cart, district, couponCode, usePoints, user, phone }) {
  const subtotal = cart.subtotal;
  const shipping = district ? shippingFee(district, subtotal) : null;
  let discount = 0;
  let coupon = null;
  let couponResult = null;
  if (couponCode) {
    couponResult = validateCoupon(couponCode, { subtotal, userId: user && user.id, phone });
    if (couponResult.ok) {
      discount = couponResult.discount;
      coupon = couponResult.coupon;
    }
  }
  let pointsUsed = 0;
  let pointsDiscount = 0;
  const pointValue = settings.getNum('point_value', 1);
  const maxPct = settings.getNum('max_points_percent', 20);
  const pointsAvailable = user ? user.loyalty_points : 0;
  const pointsMax = user && pointValue > 0 ? Math.max(0, Math.min(pointsAvailable, Math.floor(((subtotal - discount) * maxPct) / 100 / pointValue))) : 0;
  if (user && usePoints && pointsMax > 0) {
    pointsUsed = pointsMax;
    pointsDiscount = Math.round(pointsUsed * pointValue);
  }
  const total = Math.max(0, subtotal - discount - pointsDiscount) + (shipping || 0);
  return { subtotal, shipping, zone: district ? shippingZone(district) : null, discount, coupon, couponResult, pointsUsed, pointsDiscount, pointsMax, total };
}

/* ----------------------------- Placement ------------------------------ */
function generateOrderNumber() {
  const dhaka = new Date(Date.now() + 6 * 3600 * 1000).toISOString();
  const ymd = dhaka.slice(2, 4) + dhaka.slice(5, 7) + dhaka.slice(8, 10);
  for (let i = 0; i < 20; i++) {
    const n = `IC-${ymd}-${h.randomCode(4)}`;
    if (!db.get('SELECT id FROM orders WHERE order_number = ?', n)) return n;
  }
  return `IC-${ymd}-${h.randomCode(8)}`;
}

/**
 * Creates the order atomically. Throws OrderError on stock/coupon/points problems
 * (the transaction is rolled back, so nothing is half-written).
 */
function placeOrder({ user, cart, totals, customer, method, mode, lang }) {
  return db.tx(() => {
    if (!cart.items.length || cart.items.some((i) => !i.available)) throw new OrderError('cart_changed');
    for (const it of cart.items) {
      const r = it.variantId
        ? db.run('UPDATE product_variants SET stock = stock - ? WHERE id = ? AND product_id = ? AND stock >= ?', it.qty, it.variantId, it.productId, it.qty)
        : db.run('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?', it.qty, it.productId, it.qty);
      if (!r.changes) throw new OrderError('out_of_stock', it.name);
      db.run('UPDATE products SET sold_count = sold_count + ? WHERE id = ?', it.qty, it.productId);
      if (it.flashItemId) {
        const f = db.run(
          'UPDATE flash_sale_items SET sold = sold + ? WHERE id = ? AND (quantity_limit IS NULL OR sold + ? <= quantity_limit)',
          it.qty, it.flashItemId, it.qty,
        );
        if (!f.changes) throw new OrderError('flash_limit', it.name);
      }
    }

    const orderNumber = generateOrderNumber();
    const { lastInsertRowid: orderId } = db.run(
      `INSERT INTO orders (order_number, user_id, customer_name, customer_phone, customer_email, ship_district, ship_area,
        ship_address, ship_zone, note, subtotal, shipping_fee, discount, coupon_code, points_used, points_discount, total,
        payment_method, payment_mode, payment_status, status, lang)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', 'pending', ?)`,
      orderNumber, user ? user.id : null, customer.name, customer.phone, customer.email || null, customer.district,
      customer.area, customer.address, totals.zone, customer.note || null, totals.subtotal, totals.shipping, totals.discount,
      totals.coupon ? totals.coupon.code : null, totals.pointsUsed, totals.pointsDiscount, totals.total, method, mode, lang,
    );

    for (const it of cart.items) {
      const commission = db.value('SELECT commission_rate FROM seller_profiles WHERE user_id = ?', it.sellerId) || 0;
      db.run(
        `INSERT INTO order_items (order_id, product_id, variant_id, seller_id, flash_item_id, name_bn, name_en, variant_label,
          image, unit_price, quantity, line_total, commission_rate)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        orderId, it.productId, it.variantId, it.sellerId, it.flashItemId, it.name_bn, it.name_en, it.variantLabelRaw || null,
        it.image, it.unitPrice, it.qty, it.lineTotal, commission,
      );
    }

    db.run('INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES (?, ?, ?, ?)', orderId, 'pending', 'Order placed', user ? user.id : null);

    if (totals.coupon) {
      const c = db.run(
        'UPDATE coupons SET used_count = used_count + 1 WHERE id = ? AND (usage_limit IS NULL OR used_count < usage_limit)',
        totals.coupon.id,
      );
      if (!c.changes) throw new OrderError('coupon');
      db.run('INSERT INTO coupon_usages (coupon_id, order_id, user_id, phone) VALUES (?, ?, ?, ?)', totals.coupon.id, orderId, user ? user.id : null, customer.phone);
    }

    if (totals.pointsUsed > 0 && user) {
      const p = db.run('UPDATE users SET loyalty_points = loyalty_points - ? WHERE id = ? AND loyalty_points >= ?', totals.pointsUsed, user.id, totals.pointsUsed);
      if (!p.changes) throw new OrderError('points');
      db.run('INSERT INTO loyalty_transactions (user_id, order_id, points, reason) VALUES (?, ?, ?, ?)', user.id, orderId, -totals.pointsUsed, 'redeemed');
    }

    return { id: orderId, orderNumber };
  });
}

function orderErrorMessage(err, i18n) {
  const { tt } = i18n;
  switch (err.code) {
    case 'out_of_stock': return tt(`Sorry, "${err.detail}" just went out of stock. Please review your cart.`, `দুঃখিত, "${err.detail}" এইমাত্র স্টক শেষ হয়ে গেছে। কার্টটি আবার দেখুন।`);
    case 'flash_limit': return tt(`The flash sale stock for "${err.detail}" just ran out. Please review your cart.`, `"${err.detail}" এর ফ্ল্যাশ সেল স্টক শেষ হয়ে গেছে। কার্টটি আবার দেখুন।`);
    case 'coupon': return tt('This coupon can no longer be used.', 'এই কুপনটি আর ব্যবহার করা যাবে না।');
    case 'points': return tt('Your reward points balance changed. Please try again.', 'আপনার রিওয়ার্ড পয়েন্ট পরিবর্তিত হয়েছে। আবার চেষ্টা করুন।');
    default: return tt('Your cart changed. Please review it and try again.', 'আপনার কার্ট পরিবর্তিত হয়েছে। দেখে আবার চেষ্টা করুন।');
  }
}

/* ------------------------------ Workflow ------------------------------ */
const FLOW = ['pending', 'confirmed', 'processing', 'shipped', 'delivered'];
const STATUSES = [...FLOW, 'cancelled'];

function canTransition(from, to) {
  if (!STATUSES.includes(to) || from === to) return false;
  if (from === 'delivered' || from === 'cancelled') return false;
  if (to === 'cancelled') return true;
  return FLOW.indexOf(to) > FLOW.indexOf(from);
}

function nextStatuses(from) {
  return STATUSES.filter((s) => canTransition(from, s));
}

function restock(o) {
  if (o.stock_restored) return;
  for (const it of db.all('SELECT * FROM order_items WHERE order_id = ?', o.id)) {
    if (it.variant_id) db.run('UPDATE product_variants SET stock = stock + ? WHERE id = ?', it.quantity, it.variant_id);
    else if (it.product_id) db.run('UPDATE products SET stock = stock + ? WHERE id = ?', it.quantity, it.product_id);
    if (it.product_id) db.run('UPDATE products SET sold_count = MAX(0, sold_count - ?) WHERE id = ?', it.quantity, it.product_id);
    if (it.flash_item_id) db.run('UPDATE flash_sale_items SET sold = MAX(0, sold - ?) WHERE id = ?', it.quantity, it.flash_item_id);
  }
  db.run('UPDATE orders SET stock_restored = 1 WHERE id = ?', o.id);
  if (o.coupon_code) {
    const c = db.get('SELECT id FROM coupons WHERE code = ?', o.coupon_code);
    if (c) {
      db.run('UPDATE coupons SET used_count = MAX(0, used_count - 1) WHERE id = ?', c.id);
      db.run('DELETE FROM coupon_usages WHERE coupon_id = ? AND order_id = ?', c.id, o.id);
    }
  }
  if (o.user_id && o.points_used > 0) loyalty.add(o.user_id, o.points_used, 'refund', o.id);
  db.run("UPDATE payments SET status = 'cancelled', updated_at = datetime('now') WHERE order_id = ? AND status IN ('initiated','pending')", o.id);
}

function onDelivered(o, by) {
  if (o.payment_method === 'cod' && o.payment_status !== 'paid') {
    db.run("UPDATE orders SET payment_status = 'paid' WHERE id = ?", o.id);
    db.run("UPDATE payments SET status = 'paid', verified_by = ?, updated_at = datetime('now') WHERE order_id = ? AND provider = 'cod'", by || null, o.id);
  }
  if (o.user_id && !o.points_earned) {
    const per100 = settings.getNum('points_per_100', 1);
    const pts = Math.floor(((o.subtotal - o.discount - o.points_discount) / 100) * per100);
    if (pts > 0) {
      loyalty.add(o.user_id, pts, 'earned', o.id);
      db.run('UPDATE orders SET points_earned = ? WHERE id = ?', pts, o.id);
    }
  }
}

function updateStatus(orderId, to, { by = null, note = null } = {}) {
  return db.tx(() => {
    const o = db.get('SELECT * FROM orders WHERE id = ?', orderId);
    if (!o) throw new OrderError('not_found');
    if (!canTransition(o.status, to)) throw new OrderError('bad_transition');
    db.run(
      "UPDATE orders SET status = ?, cancel_reason = CASE WHEN ? = 'cancelled' THEN ? ELSE cancel_reason END, updated_at = datetime('now') WHERE id = ?",
      to, to, note, orderId,
    );
    db.run('INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES (?, ?, ?, ?)', orderId, to, note, by);
    if (to === 'cancelled') restock(o);
    if (to === 'delivered') onDelivered(o, by);
    return { from: o.status, to };
  });
}

/* ------------------------------ Payments ------------------------------ */
function createPayment(order, { method, provider, mode, tranId }) {
  db.run(
    'INSERT INTO payments (order_id, method, provider, mode, amount, status, tran_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
    order.id, method, provider, mode, order.total, 'initiated', tranId,
  );
  return db.get('SELECT * FROM payments WHERE tran_id = ?', tranId);
}

/** Updates a payment row and mirrors the result onto the order. Idempotent. */
function setPaymentStatus(paymentId, status, { providerRef, providerTrx, raw, by, payerAccount } = {}) {
  return db.tx(() => {
    const p = db.get('SELECT * FROM payments WHERE id = ?', paymentId);
    if (!p) return null;
    if (p.status === 'paid' && status !== 'refunded') return p; // never downgrade a confirmed payment
    db.run(
      `UPDATE payments SET status = ?, provider_ref = COALESCE(?, provider_ref), provider_trx = COALESCE(?, provider_trx),
       raw = COALESCE(?, raw), verified_by = COALESCE(?, verified_by), payer_account = COALESCE(?, payer_account),
       updated_at = datetime('now') WHERE id = ?`,
      status, providerRef || null, providerTrx || null, raw ? JSON.stringify(raw).slice(0, 8000) : null, by || null,
      payerAccount || null, paymentId,
    );
    const o = db.get('SELECT * FROM orders WHERE id = ?', p.order_id);
    let orderStatus = o.payment_status;
    if (status === 'paid') orderStatus = 'paid';
    else if (status === 'refunded') orderStatus = 'refunded';
    else if (status === 'pending' && o.payment_status !== 'paid') orderStatus = 'pending';
    else if ((status === 'failed' || status === 'cancelled') && o.payment_status !== 'paid') orderStatus = 'failed';
    if (orderStatus !== o.payment_status) {
      db.run("UPDATE orders SET payment_status = ?, updated_at = datetime('now') WHERE id = ?", orderStatus, o.id);
      const notes = { paid: 'Payment confirmed', failed: 'Payment failed / cancelled', pending: 'Payment submitted for verification', refunded: 'Payment refunded' };
      db.run('INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES (?, ?, ?, ?)', o.id, o.status, `${notes[orderStatus] || orderStatus} (${p.provider}${p.mode === 'demo' ? ' — TEST MODE' : ''})`, by || null);
    }
    return db.get('SELECT * FROM payments WHERE id = ?', paymentId);
  });
}

/** Who may view an order page: its customer, the guest who placed it in this session, or staff. */
function canView(req, order) {
  if (!order) return false;
  if (req.user && (req.user.role === 'owner' || req.user.role === 'admin')) return true;
  if (req.user && order.user_id === req.user.id) return true;
  const guest = (req.session && req.session.guestOrders) || [];
  return guest.includes(order.order_number);
}

function orderWithItems(id) {
  const o = db.get('SELECT * FROM orders WHERE id = ?', id);
  if (!o) return null;
  o.items = db.all('SELECT oi.*, p.slug FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ? ORDER BY oi.id', id);
  o.history = db.all(
    `SELECT hst.*, u.name AS by_name FROM order_status_history hst LEFT JOIN users u ON u.id = hst.changed_by
     WHERE hst.order_id = ? ORDER BY hst.id`,
    id,
  );
  o.payments = db.all('SELECT * FROM payments WHERE order_id = ? ORDER BY id DESC', id);
  return o;
}

module.exports = {
  OrderError, shippingZone, shippingFee, validateCoupon, couponMessage, computeTotals, generateOrderNumber,
  placeOrder, orderErrorMessage, FLOW, STATUSES, canTransition, nextStatuses, updateStatus,
  createPayment, setPaymentStatus, canView, orderWithItems,
};
