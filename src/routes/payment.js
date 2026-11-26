'use strict';
/**
 * Payment provider callbacks. An order is marked PAID only after the provider confirms it
 * server-to-server (bKash execute/query, SSLCommerz validation API) with the exact amount.
 * The demo simulator exists only when PAYMENT_DEMO_MODE is enabled and is labelled TEST everywhere.
 */
const express = require('express');
const db = require('../db');
const h = require('../lib/helpers');
const config = require('../config');
const orders = require('../lib/orders');
const { bkash, sslcommerz } = require('../lib/payments');

const router = express.Router();

const sameAmount = (a, b) => Math.abs(Number(a) - Number(b)) < 0.01;
const orderNumberOf = (p) => db.value('SELECT order_number FROM orders WHERE id = ?', p.order_id);

/* --------------------------------- bKash --------------------------------- */
router.get('/payment/bkash/callback', async (req, res) => {
  const { tt } = req.i18n;
  const paymentID = h.str(req.query.paymentID, 100);
  const status = h.str(req.query.status, 20);
  const p = paymentID ? db.get("SELECT * FROM payments WHERE provider = 'bkash' AND provider_ref = ?", paymentID) : null;
  if (!p) return res.status(400).page('errors/404', { title: '400' });
  const url = `/orders/${orderNumberOf(p)}`;
  if (p.status === 'paid') return res.redirect(url);

  if (status !== 'success') {
    orders.setPaymentStatus(p.id, status === 'cancel' ? 'cancelled' : 'failed', { raw: { callbackStatus: status } });
    res.flash('error', tt('bKash payment was not completed. You can try again or choose Cash on Delivery.', 'বিকাশ পেমেন্ট সম্পন্ন হয়নি। আবার চেষ্টা করুন অথবা ক্যাশ অন ডেলিভারি বেছে নিন।'));
    return res.redirect(url);
  }

  let data = null;
  try { data = await bkash.executePayment(paymentID); } catch (err) { console.error('[bkash] execute failed:', err.message); }
  if (!data || data.transactionStatus !== 'Completed') {
    try { data = await bkash.queryPayment(paymentID); } catch (err) { console.error('[bkash] query failed:', err.message); }
  }
  if (data && data.transactionStatus === 'Completed' && sameAmount(data.amount, p.amount)) {
    orders.setPaymentStatus(p.id, 'paid', { providerTrx: data.trxID, raw: data, payerAccount: data.customerMsisdn });
    res.flash('success', tt('Payment successful! Thank you.', 'পেমেন্ট সফল হয়েছে! ধন্যবাদ।'));
  } else {
    orders.setPaymentStatus(p.id, 'failed', { raw: data || { error: 'no confirmation' } });
    res.flash('error', tt('We could not confirm your bKash payment. If money was deducted, please contact support with your TrxID.', 'আপনার বিকাশ পেমেন্ট নিশ্চিত করা যায়নি। টাকা কেটে থাকলে TrxID সহ সাপোর্টে যোগাযোগ করুন।'));
  }
  res.redirect(url);
});

/* ------------------------------- SSLCommerz ------------------------------ */
async function verifySsl(body) {
  const tranId = h.str(body.tran_id, 100);
  const p = tranId ? db.get("SELECT * FROM payments WHERE provider = 'sslcommerz' AND tran_id = ?", tranId) : null;
  if (!p) return { p: null, ok: false };
  if (p.status === 'paid') return { p, ok: true };
  const valId = h.str(body.val_id, 100);
  if (!valId) return { p, ok: false };
  try {
    const v = await sslcommerz.validate(valId);
    const ok = ['VALID', 'VALIDATED'].includes(v.status) && v.tran_id === p.tran_id && sameAmount(v.amount, p.amount) && (v.currency || 'BDT') === 'BDT';
    if (ok) orders.setPaymentStatus(p.id, 'paid', { providerTrx: v.bank_tran_id || v.val_id, raw: v });
    return { p, ok };
  } catch (err) {
    console.error('[sslcommerz] validation failed:', err.message);
    return { p, ok: false };
  }
}

router.post('/payment/ssl/ipn', async (req, res) => {
  await verifySsl(req.body || {});
  res.type('text').send('OK');
});

router.post('/payment/ssl/:result', async (req, res) => {
  const { tt } = req.i18n;
  const result = req.params.result;
  if (!['success', 'fail', 'cancel'].includes(result)) return res.status(404).send('Not found');
  const body = req.body || {};
  let p;
  let ok = false;
  if (result === 'success') ({ p, ok } = await verifySsl(body));
  else p = db.get("SELECT * FROM payments WHERE provider = 'sslcommerz' AND tran_id = ?", h.str(body.tran_id, 100));
  if (!p) return res.redirect(303, '/');
  if (!ok && p.status !== 'paid') orders.setPaymentStatus(p.id, result === 'cancel' ? 'cancelled' : 'failed', { raw: { result, status: body.status || null } });
  res.flash(ok ? 'success' : 'error', ok
    ? tt('Payment successful! Thank you.', 'পেমেন্ট সফল হয়েছে! ধন্যবাদ।')
    : tt('Online payment was not completed. You can try again or choose Cash on Delivery.', 'অনলাইন পেমেন্ট সম্পন্ন হয়নি। আবার চেষ্টা করুন অথবা ক্যাশ অন ডেলিভারি বেছে নিন।'));
  res.redirect(303, `/orders/${orderNumberOf(p)}`);
});

/* ---------------------------- Demo / test mode ---------------------------- */
function demoPayment(req) {
  if (!config.paymentDemoMode) return null;
  const p = db.get("SELECT * FROM payments WHERE provider = 'demo' AND tran_id = ?", h.str(req.params.tran, 100));
  if (!p) return null;
  const order = db.get('SELECT * FROM orders WHERE id = ?', p.order_id);
  if (!orders.canView(req, order)) return null;
  return { p, order };
}

router.get('/payment/demo/:tran', (req, res, next) => {
  const d = demoPayment(req);
  if (!d) return next();
  res.page('shop/pay-demo', { title: req.i18n.tt('Test payment', 'টেস্ট পেমেন্ট'), payment: d.p, order: d.order, noIndex: true });
});

router.post('/payment/demo/:tran', (req, res, next) => {
  const { tt } = req.i18n;
  const d = demoPayment(req);
  if (!d) return next();
  const action = req.body.action;
  const status = action === 'success' ? 'paid' : action === 'cancel' ? 'cancelled' : 'failed';
  if (d.p.status !== 'paid') {
    orders.setPaymentStatus(d.p.id, status, { providerTrx: 'TEST-' + h.randomCode(8), raw: { demo: true, action } });
  }
  res.flash(status === 'paid' ? 'success' : 'error', status === 'paid'
    ? tt('TEST payment marked as successful (no real money was charged).', 'টেস্ট পেমেন্ট সফল হিসেবে চিহ্নিত হয়েছে (কোনো আসল টাকা কাটা হয়নি)।')
    : tt('TEST payment was not completed.', 'টেস্ট পেমেন্ট সম্পন্ন হয়নি।'));
  res.redirect(`/orders/${d.order.order_number}`);
});

module.exports = router;
