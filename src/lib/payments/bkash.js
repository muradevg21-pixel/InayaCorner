'use strict';
/**
 * bKash Tokenized Checkout (server-to-server). Credentials come ONLY from environment variables:
 * BKASH_BASE_URL, BKASH_APP_KEY, BKASH_APP_SECRET, BKASH_USERNAME, BKASH_PASSWORD.
 *
 * Flow: grant token -> create payment (redirect customer to bkashURL) -> bKash redirects back to
 * /payment/bkash/callback -> we EXECUTE the payment server-side and only mark the order paid
 * when bKash answers transactionStatus === 'Completed' with the exact amount.
 */
const config = require('../../config');

let token = null;
let tokenExpires = 0;

const isConfigured = () => {
  const c = config.bkash;
  return Boolean(c.appKey && c.appSecret && c.username && c.password);
};

async function call(path, body, headers = {}) {
  const res = await fetch(config.bkash.baseUrl + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`bKash HTTP ${res.status}: ${data.statusMessage || data.errorMessage || ''}`);
  return data;
}

async function grantToken() {
  if (token && Date.now() < tokenExpires) return token;
  const c = config.bkash;
  const data = await call(
    '/tokenized/checkout/token/grant',
    { app_key: c.appKey, app_secret: c.appSecret },
    { username: c.username, password: c.password },
  );
  if (!data.id_token) throw new Error('bKash token grant failed: ' + (data.statusMessage || data.msg || 'unknown error'));
  token = data.id_token;
  tokenExpires = Date.now() + Math.max(60, Number(data.expires_in || 3600) - 300) * 1000;
  return token;
}

async function authed(path, body) {
  const t = await grantToken();
  return call(path, body, { Authorization: t, 'X-APP-Key': config.bkash.appKey });
}

async function createPayment({ amount, invoice, payerReference, callbackURL }) {
  const data = await authed('/tokenized/checkout/create', {
    mode: '0011',
    payerReference: String(payerReference || invoice).slice(0, 50),
    callbackURL,
    amount: Number(amount).toFixed(2),
    currency: 'BDT',
    intent: 'sale',
    merchantInvoiceNumber: invoice,
  });
  if (!data.paymentID || !data.bkashURL) {
    throw new Error('bKash create payment failed: ' + (data.statusMessage || data.errorMessage || 'unknown error'));
  }
  return data;
}

const executePayment = (paymentID) => authed('/tokenized/checkout/execute', { paymentID });
const queryPayment = (paymentID) => authed('/tokenized/checkout/payment/status', { paymentID });

module.exports = { isConfigured, createPayment, executePayment, queryPayment };
