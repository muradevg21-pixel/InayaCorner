'use strict';
/**
 * SSLCommerz hosted payment gateway — covers Visa/Mastercard/Amex debit & credit cards, bKash, Nagad,
 * Rocket and internet banking. Credentials come ONLY from environment variables:
 * SSLCZ_STORE_ID, SSLCZ_STORE_PASSWORD, SSLCZ_SANDBOX (true/false).
 *
 * The order is marked paid only after the Validation API confirms the val_id is VALID/VALIDATED
 * for the same tran_id, amount and currency.
 */
const config = require('../../config');

const base = () => (config.sslcommerz.sandbox ? 'https://sandbox.sslcommerz.com' : 'https://securepay.sslcommerz.com');
const isConfigured = () => Boolean(config.sslcommerz.storeId && config.sslcommerz.storePassword);

// Pre-selects a group of payment options on the SSLCommerz page.
const METHOD_HINT = {
  bkash: 'mobilebank',
  nagad: 'mobilebank',
  rocket: 'mobilebank',
  card: 'visacard,mastercard,amexcard',
};

async function initSession({ order, items, tranId, method, fallbackEmail }) {
  const body = new URLSearchParams({
    store_id: config.sslcommerz.storeId,
    store_passwd: config.sslcommerz.storePassword,
    total_amount: Number(order.total).toFixed(2),
    currency: 'BDT',
    tran_id: tranId,
    success_url: `${config.baseUrl}/payment/ssl/success`,
    fail_url: `${config.baseUrl}/payment/ssl/fail`,
    cancel_url: `${config.baseUrl}/payment/ssl/cancel`,
    ipn_url: `${config.baseUrl}/payment/ssl/ipn`,
    cus_name: order.customer_name,
    cus_email: order.customer_email || fallbackEmail || 'customer@example.com',
    cus_add1: order.ship_address,
    cus_city: order.ship_district,
    cus_postcode: '0000',
    cus_country: 'Bangladesh',
    cus_phone: order.customer_phone,
    shipping_method: 'Courier',
    ship_name: order.customer_name,
    ship_add1: order.ship_address,
    ship_city: order.ship_district,
    ship_postcode: '0000',
    ship_country: 'Bangladesh',
    num_of_item: String(items.reduce((s, i) => s + i.quantity, 0)),
    product_name: items.map((i) => i.name_en).join(', ').slice(0, 250) || 'InayaCorner order',
    product_category: 'Fashion & Lifestyle',
    product_profile: 'physical-goods',
    value_a: order.order_number,
  });
  if (METHOD_HINT[method]) body.set('multi_card_name', METHOD_HINT[method]);
  const res = await fetch(base() + '/gwprocess/v4/api.php', { method: 'POST', body, signal: AbortSignal.timeout(30000) });
  const data = await res.json().catch(() => ({}));
  if (data.status !== 'SUCCESS' || !data.GatewayPageURL) {
    throw new Error('SSLCommerz session failed: ' + (data.failedreason || `HTTP ${res.status}`));
  }
  return data;
}

async function validate(valId) {
  const u = new URL(base() + '/validator/api/validationserverAPI.php');
  u.search = new URLSearchParams({
    val_id: valId,
    store_id: config.sslcommerz.storeId,
    store_passwd: config.sslcommerz.storePassword,
    v: '1',
    format: 'json',
  }).toString();
  const res = await fetch(u, { signal: AbortSignal.timeout(30000) });
  return res.json();
}

module.exports = { isConfigured, initSession, validate };
