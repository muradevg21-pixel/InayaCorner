'use strict';
/** Admin: orders (list, details, status workflow, payment verification, invoice) and reports. */
const express = require('express');
const db = require('../../db');
const h = require('../../lib/helpers');
const auth = require('../../lib/auth');
const orders = require('../../lib/orders');

const router = express.Router();
const D = 'layouts/dashboard';
const canOrders = auth.requirePerm('orders');
const canReports = auth.requirePerm('reports');

function orderFilters(q) {
  const f = {
    q: h.str(q.q, 60), status: h.str(q.status, 20), pay: h.str(q.pay, 20), method: h.str(q.method, 20),
    from: /^\d{4}-\d{2}-\d{2}$/.test(q.from || '') ? q.from : '', to: /^\d{4}-\d{2}-\d{2}$/.test(q.to || '') ? q.to : '',
  };
  const where = ['1'];
  const params = [];
  if (f.q) {
    const l = '%' + h.escapeLike(f.q) + '%';
    where.push("(o.order_number LIKE ? ESCAPE '\\' OR o.customer_phone LIKE ? ESCAPE '\\' OR o.customer_name LIKE ? ESCAPE '\\')");
    params.push(l, l, l);
  }
  if (f.status) { where.push('o.status = ?'); params.push(f.status); }
  if (f.pay) { where.push('o.payment_status = ?'); params.push(f.pay); }
  if (f.method) { where.push('o.payment_method = ?'); params.push(f.method); }
  if (f.from) { where.push("date(o.created_at, '+6 hours') >= ?"); params.push(f.from); }
  if (f.to) { where.push("date(o.created_at, '+6 hours') <= ?"); params.push(f.to); }
  return { f, where: where.join(' AND '), params };
}

router.get('/orders', canOrders, (req, res) => {
  const { f, where, params } = orderFilters(req.query);
  const total = db.value(`SELECT COUNT(*) FROM orders o WHERE ${where}`, ...params);
  const pg = h.paginate(total, h.int(req.query.page, 1), 25);
  const list = db.all(
    `SELECT o.*, (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) AS item_count FROM orders o WHERE ${where} ORDER BY o.id DESC LIMIT ? OFFSET ?`,
    ...params, pg.perPage, pg.offset,
  );
  const counts = Object.fromEntries(db.all('SELECT status, COUNT(*) AS n FROM orders GROUP BY status').map((r) => [r.status, r.n]));
  res.page('admin/orders', { title: req.i18n.tt('Orders', 'অর্ডার'), section: 'orders', list, pg, f, counts }, D);
});

router.get('/orders/export.csv', canReports, (req, res) => {
  const { where, params } = orderFilters(req.query);
  const rows = db.all(`SELECT o.* FROM orders o WHERE ${where} ORDER BY o.id DESC LIMIT 20000`, ...params);
  const cols = ['order_number', 'created_at', 'status', 'payment_method', 'payment_status', 'customer_name', 'customer_phone', 'customer_email', 'ship_district', 'ship_area', 'ship_address', 'subtotal', 'shipping_fee', 'discount', 'points_discount', 'total', 'coupon_code'];
  const esc = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // prevent spreadsheet formula injection
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '﻿' + [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\r\n');
  auth.audit(req, 'orders.export', 'order', null, `${rows.length} rows`);
  res.set('Content-Disposition', `attachment; filename="inayacorner-orders-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.type('text/csv').send(csv);
});

function loadOrder(req) {
  const o = orders.orderWithItems(h.int(req.params.id, 0));
  if (o) {
    o.shops = Object.fromEntries(db.all(
      'SELECT sp.user_id, sp.shop_name FROM seller_profiles sp WHERE sp.user_id IN (SELECT seller_id FROM order_items WHERE order_id = ?)',
      o.id,
    ).map((r) => [r.user_id, r.shop_name]));
    o.customer = o.user_id ? db.get('SELECT id, name, email, phone, loyalty_points FROM users WHERE id = ?', o.user_id) : null;
  }
  return o;
}

router.get('/orders/:id', canOrders, (req, res, next) => {
  const order = loadOrder(req);
  if (!order) return next();
  res.page('admin/order', { title: order.order_number, section: 'orders', order, next: orders.nextStatuses(order.status) }, D);
});

router.get('/orders/:id/invoice', canOrders, (req, res, next) => {
  const order = loadOrder(req);
  if (!order) return next();
  res.render('admin/invoice', { order, noIndex: true });
});

router.post('/orders/:id/status', canOrders, (req, res) => {
  const { tt } = req.i18n;
  const id = h.int(req.params.id, 0);
  const to = h.str(req.body.status, 20);
  const note = h.str(req.body.note, 300) || null;
  const courier = h.str(req.body.courier, 60);
  const tracking = h.str(req.body.tracking_code, 80);
  try {
    if (courier || tracking) db.run('UPDATE orders SET courier = COALESCE(NULLIF(?, \'\'), courier), tracking_code = COALESCE(NULLIF(?, \'\'), tracking_code) WHERE id = ?', courier, tracking, id);
    if (to) {
      const r = orders.updateStatus(id, to, { by: req.user.id, note });
      auth.audit(req, 'order.status', 'order', id, r);
      res.flash('success', tt('Order status updated.', 'অর্ডারের স্ট্যাটাস আপডেট হয়েছে।'));
    } else if (courier || tracking) {
      res.flash('success', tt('Delivery details saved.', 'ডেলিভারির তথ্য সংরক্ষিত হয়েছে।'));
    }
  } catch (err) {
    if (!(err instanceof orders.OrderError)) throw err;
    res.flash('error', tt('That status change is not allowed for this order.', 'এই অর্ডারের জন্য এই স্ট্যাটাস পরিবর্তন অনুমোদিত নয়।'));
  }
  res.redirect(`/admin/orders/${id}`);
});

/** Admin payment actions: verify/reject a manual payment, mark COD collected, mark refunded. */
router.post('/orders/:id/payments/:pid', canOrders, (req, res) => {
  const { tt } = req.i18n;
  const id = h.int(req.params.id, 0);
  const p = db.get('SELECT * FROM payments WHERE id = ? AND order_id = ?', h.int(req.params.pid, 0), id);
  const action = req.body.action;
  if (p) {
    if (action === 'verify' && p.provider === 'manual' && p.status === 'pending') {
      orders.setPaymentStatus(p.id, 'paid', { by: req.user.id });
      res.flash('success', tt('Payment verified and marked as paid.', 'পেমেন্ট যাচাই করে পরিশোধিত হিসেবে চিহ্নিত করা হয়েছে।'));
    } else if (action === 'reject' && p.provider === 'manual' && p.status === 'pending') {
      orders.setPaymentStatus(p.id, 'failed', { by: req.user.id, raw: { rejectedBy: req.user.id } });
      res.flash('info', tt('Payment rejected. The customer can submit it again.', 'পেমেন্ট প্রত্যাখ্যান করা হয়েছে। কাস্টমার আবার জমা দিতে পারবেন।'));
    } else if (action === 'collected' && p.provider === 'cod' && p.status !== 'paid') {
      orders.setPaymentStatus(p.id, 'paid', { by: req.user.id });
      res.flash('success', tt('Cash marked as collected.', 'ক্যাশ সংগ্রহ হয়েছে হিসেবে চিহ্নিত।'));
    } else if (action === 'refunded' && p.status === 'paid') {
      orders.setPaymentStatus(p.id, 'refunded', { by: req.user.id });
      res.flash('info', tt('Payment marked as refunded.', 'পেমেন্ট ফেরত হিসেবে চিহ্নিত।'));
    }
    auth.audit(req, 'payment.' + action, 'payment', p.id, { order: id });
  }
  res.redirect(`/admin/orders/${id}`);
});

/* --------------------------------- Reports -------------------------------- */
router.get('/reports', canReports, (req, res) => {
  const today = new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
  const monthAgo = new Date(Date.now() + 6 * 3600 * 1000 - 29 * 86400000).toISOString().slice(0, 10);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : monthAgo;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : today;
  const range = "date(o.created_at, '+6 hours') BETWEEN ? AND ?";
  const valid = `${range} AND o.status != 'cancelled'`;
  const summary = db.get(
    `SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS revenue, COALESCE(AVG(total), 0) AS aov,
            COALESCE(SUM(discount + points_discount), 0) AS discounts, COALESCE(SUM(shipping_fee), 0) AS shipping
     FROM orders o WHERE ${valid}`, from, to,
  );
  summary.cancelled = db.value(`SELECT COUNT(*) FROM orders o WHERE ${range} AND o.status = 'cancelled'`, from, to);
  summary.delivered = db.value(`SELECT COALESCE(SUM(total), 0) FROM orders o WHERE ${range} AND o.status = 'delivered'`, from, to);
  summary.items = db.value(`SELECT COALESCE(SUM(oi.quantity), 0) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE ${valid}`, from, to);
  const daily = db.all(`SELECT date(o.created_at, '+6 hours') AS d, COUNT(*) AS orders, SUM(total) AS total FROM orders o WHERE ${valid} GROUP BY d ORDER BY d`, from, to);
  const byStatus = db.all(`SELECT status, COUNT(*) AS n, SUM(total) AS total FROM orders o WHERE ${range} GROUP BY status`, from, to);
  const byMethod = db.all(`SELECT payment_method AS method, COUNT(*) AS n, SUM(total) AS total FROM orders o WHERE ${valid} GROUP BY payment_method ORDER BY total DESC`, from, to);
  const topProducts = db.all(
    `SELECT oi.product_id, oi.name_bn, oi.name_en, SUM(oi.quantity) AS qty, SUM(oi.line_total) AS total
     FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE ${valid} GROUP BY oi.product_id ORDER BY total DESC LIMIT 10`, from, to,
  );
  const topSellers = db.all(
    `SELECT sp.shop_name, sp.is_official, SUM(oi.quantity) AS qty, SUM(oi.line_total) AS total,
            SUM(oi.line_total * oi.commission_rate / 100.0) AS commission
     FROM order_items oi JOIN orders o ON o.id = oi.order_id LEFT JOIN seller_profiles sp ON sp.user_id = oi.seller_id
     WHERE ${valid} GROUP BY oi.seller_id ORDER BY total DESC LIMIT 10`, from, to,
  );
  const topCategories = db.all(
    `SELECT c.name_bn, c.name_en, SUM(oi.quantity) AS qty, SUM(oi.line_total) AS total
     FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id LEFT JOIN categories c ON c.id = p.category_id
     WHERE ${valid} GROUP BY p.category_id ORDER BY total DESC LIMIT 8`, from, to,
  );
  res.page('admin/reports', { title: req.i18n.tt('Reports', 'রিপোর্ট'), section: 'reports', from, to, summary, daily, byStatus, byMethod, topProducts, topSellers, topCategories }, D);
});

module.exports = router;
