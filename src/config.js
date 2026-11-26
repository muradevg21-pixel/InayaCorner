'use strict';
/**
 * Central configuration. Reads `.env` (if present) using Node's built-in loader,
 * then exposes typed settings. Secrets live ONLY in environment variables —
 * never in the database, templates or browser code.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envFile);
}

const env = process.env;
const isProd = env.NODE_ENV === 'production';
const bool = (v, d) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(String(v)));

const dataDir = path.resolve(ROOT, env.DATA_DIR || 'data');
fs.mkdirSync(dataDir, { recursive: true });

function sessionSecret() {
  if (env.SESSION_SECRET && env.SESSION_SECRET.length >= 16) return env.SESSION_SECRET;
  if (isProd) {
    throw new Error('SESSION_SECRET must be set (at least 16 characters) when NODE_ENV=production');
  }
  // Development convenience: generate once and keep it in the data folder.
  const file = path.join(dataDir, '.session-secret');
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'));
  return fs.readFileSync(file, 'utf8').trim();
}

const port = parseInt(env.PORT, 10) || 3000;

module.exports = {
  ROOT,
  isProd,
  port,
  host: env.HOST || '0.0.0.0',
  baseUrl: (env.BASE_URL || `http://localhost:${port}`).replace(/\/+$/, ''),
  dataDir,
  dbPath: path.resolve(ROOT, env.DB_PATH || path.join(dataDir, 'inayacorner.db')),
  uploadDir: path.resolve(ROOT, env.UPLOAD_DIR || 'uploads'),
  sessionSecret: sessionSecret(),
  // Set TRUST_PROXY=1 when running behind Nginx/Cloudflare/Hostinger proxy so secure cookies & IPs work.
  trustProxy: env.TRUST_PROXY ? (/^\d+$/.test(env.TRUST_PROXY) ? parseInt(env.TRUST_PROXY, 10) : bool(env.TRUST_PROXY, false)) : false,
  secureCookies: bool(env.SECURE_COOKIES, isProd),

  // Demo/test payment simulator. ON by default in development, OFF in production.
  paymentDemoMode: bool(env.PAYMENT_DEMO_MODE, !isProd),

  bkash: {
    baseUrl: (env.BKASH_BASE_URL || 'https://tokenized.sandbox.bka.sh/v1.2.0-beta').replace(/\/+$/, ''),
    appKey: env.BKASH_APP_KEY || '',
    appSecret: env.BKASH_APP_SECRET || '',
    username: env.BKASH_USERNAME || '',
    password: env.BKASH_PASSWORD || '',
  },
  sslcommerz: {
    storeId: env.SSLCZ_STORE_ID || '',
    storePassword: env.SSLCZ_STORE_PASSWORD || '',
    sandbox: bool(env.SSLCZ_SANDBOX, true),
  },
  smtp: {
    host: env.SMTP_HOST || '',
    port: parseInt(env.SMTP_PORT, 10) || 587,
    secure: bool(env.SMTP_SECURE, false),
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.MAIL_FROM || 'InayaCorner <no-reply@inayacorner.com>',
  },
  owner: {
    name: env.OWNER_NAME || 'Umme Salma Lima',
    email: (env.OWNER_EMAIL || 'ummesalmalima4@gmail.com').toLowerCase(),
    phone: env.OWNER_PHONE || '01851791733',
    password: env.OWNER_PASSWORD || '',
  },
};
