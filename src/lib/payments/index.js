'use strict';
/**
 * Payment method registry.
 *
 * Each customer-facing method resolves to one "mode":
 *   offline – Cash on Delivery (collected by the courier; marked paid when the order is delivered)
 *   live    – real provider (bKash Tokenized API or SSLCommerz), confirmed by verified callbacks
 *   manual  – customer sends money to the shop's wallet number and submits the TrxID; an admin verifies it
 *   demo    – clearly labelled TEST simulator, only when PAYMENT_DEMO_MODE is on (never real money)
 * A method with no usable mode is hidden from checkout.
 */
const config = require('../../config');
const db = require('../../db');
const h = require('../helpers');
const settings = require('../settings');
const orders = require('../orders');
const bkash = require('./bkash');
const sslcommerz = require('./sslcommerz');

const METHODS = ['cod', 'bkash', 'nagad', 'rocket', 'card', 'gateway'];

function resolve(method) {
  const demo = config.paymentDemoMode ? { method, mode: 'demo', provider: 'demo' } : null;
  switch (method) {
    case 'cod':
      return settings.getBool('cod_enabled') ? { method, mode: 'offline', provider: 'cod' } : null;
    case 'bkash':
      if (bkash.isConfigured()) return { method, mode: 'live', provider: 'bkash' };
      if (sslcommerz.isConfigured()) return { method, mode: 'live', provider: 'sslcommerz' };
      if (settings.get('manual_bkash_number')) return { method, mode: 'manual', provider: 'manual', account: settings.get('manual_bkash_number') };
      return demo;
    case 'nagad':
    case 'rocket':
      if (sslcommerz.isConfigured()) return { method, mode: 'live', provider: 'sslcommerz' };
      if (settings.get(`manual_${method}_number`)) return { method, mode: 'manual', provider: 'manual', account: settings.get(`manual_${method}_number`) };
      return demo;
    case 'card':
    case 'gateway':
      if (sslcommerz.isConfigured()) return { method, mode: 'live', provider: 'sslcommerz' };
      return demo;
    default:
      return null;
  }
}

const available = () => METHODS.map(resolve).filter(Boolean);

function status() {
  return {
    demoMode: config.paymentDemoMode,
    bkash: bkash.isConfigured(),
    sslcommerz: sslcommerz.isConfigured(),
    sslSandbox: config.sslcommerz.sandbox,
    bkashSandbox: /sandbox/i.test(config.bkash.baseUrl),
  };
}

/**
 * Starts payment for an order. Returns { redirect } — the URL to send the customer to.
 * Never marks anything as paid here.
 */
async function start(order, r) {
  const tranId = `${order.order_number}-${h.randomCode(4)}`;
  const payment = orders.createPayment(order, { method: r.method, provider: r.provider, mode: r.mode, tranId });
  const orderUrl = `/orders/${order.order_number}`;

  if (r.provider === 'cod') return { redirect: orderUrl + '?placed=1' };
  if (r.provider === 'manual') return { redirect: orderUrl + '?placed=1' };
  if (r.provider === 'demo') return { redirect: `/payment/demo/${tranId}` };

  try {
    if (r.provider === 'bkash') {
      const data = await bkash.createPayment({
        amount: order.total,
        invoice: order.order_number,
        payerReference: order.customer_phone,
        callbackURL: `${config.baseUrl}/payment/bkash/callback`,
      });
      db.run("UPDATE payments SET provider_ref = ?, status = 'pending', updated_at = datetime('now') WHERE id = ?", data.paymentID, payment.id);
      return { redirect: data.bkashURL };
    }
    if (r.provider === 'sslcommerz') {
      const items = db.all('SELECT name_en, quantity FROM order_items WHERE order_id = ?', order.id);
      const data = await sslcommerz.initSession({ order, items, tranId, method: r.method, fallbackEmail: settings.get('email') });
      db.run("UPDATE payments SET provider_ref = ?, status = 'pending', updated_at = datetime('now') WHERE id = ?", data.sessionkey || null, payment.id);
      return { redirect: data.GatewayPageURL };
    }
  } catch (err) {
    console.error('[payment] start failed:', err.message);
    orders.setPaymentStatus(payment.id, 'failed', { raw: { error: err.message } });
    return { redirect: orderUrl + '?payment=error', error: err.message };
  }
  return { redirect: orderUrl };
}

module.exports = { METHODS, resolve, available, status, start, bkash, sslcommerz };
