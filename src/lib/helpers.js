'use strict';
/** Small, dependency-free helpers shared by routes and views. */
const crypto = require('crypto');

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const toBnDigits = (s) => String(s).replace(/[0-9]/g, (d) => BN_DIGITS[d]);

function num(n, lang) {
  const v = Number(n) || 0;
  const s = v.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return lang === 'bn' ? toBnDigits(s) : s;
}

function money(n, lang) {
  return '৳' + num(Math.round(Number(n) || 0), lang);
}

/** Parse a stored UTC 'YYYY-MM-DD HH:MM:SS' string into a Date. */
function parseUtc(s) {
  if (!s) return null;
  if (s instanceof Date) return s;
  const iso = String(s).includes('T') ? String(s) : String(s).replace(' ', 'T') + 'Z';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

function fmtDate(s, lang, withTime = false) {
  const d = parseUtc(s);
  if (!d) return '';
  const opts = { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short', year: 'numeric' };
  if (withTime) Object.assign(opts, { hour: 'numeric', minute: '2-digit' });
  return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', opts).format(d);
}

const sqlNow = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const sqlDate = (d) => d.toISOString().replace('T', ' ').slice(0, 19);

/** '2026-11-27T18:00' typed in Dhaka time -> UTC SQL string. */
function dhakaInputToUtc(v) {
  if (!v) return null;
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return null;
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - 6 * 3600 * 1000;
  return sqlDate(new Date(ms));
}

/** UTC SQL string -> value for <input type="datetime-local"> in Dhaka time. */
function utcToDhakaInput(s) {
  const d = parseUtc(s);
  if (!d) return '';
  return new Date(d.getTime() + 6 * 3600 * 1000).toISOString().slice(0, 16);
}

function slugify(text) {
  const base = String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70);
  return base || 'item-' + crypto.randomBytes(3).toString('hex');
}

/** Ensure slug is unique in `table` (optionally ignoring row `exceptId`). Table/column names are internal constants. */
function uniqueSlug(db, table, text, exceptId = 0, column = 'slug', idColumn = 'id') {
  const base = slugify(text);
  let slug = base;
  let i = 2;
  while (db.get(`SELECT ${idColumn} FROM ${table} WHERE ${column} = ? AND ${idColumn} != ?`, slug, exceptId)) {
    slug = `${base}-${i++}`;
  }
  return slug;
}

const escapeLike = (s) => String(s).replace(/[\\%_]/g, (c) => '\\' + c);

const arr = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const int = (v, d = 0) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : d;
};
const float = (v, d = 0) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : d;
};
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const str = (v, max = 500) => (v === undefined || v === null ? '' : String(v).trim().slice(0, max));
const checkbox = (v) => (arr(v).some((x) => x === 'on' || x === '1' || x === 'true') ? 1 : 0);

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Tiny, safe "markdown-lite" renderer for CMS pages and descriptions.
 * Escapes ALL HTML first, then supports: ## headings, - lists, **bold**, *italic*, blank-line paragraphs.
 */
function renderText(src) {
  if (!src) return '';
  const lines = escapeHtml(src).replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let list = false;
  let para = [];
  const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|\W)\*(?!\s)(.+?)\*(?=\W|$)/g, '$1<em>$2</em>');
  const flushPara = () => {
    if (para.length) out.push('<p>' + inline(para.join('<br>')) + '</p>');
    para = [];
  };
  const closeList = () => {
    if (list) out.push('</ul>');
    list = false;
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (/^#{2,3}\s+/.test(line)) {
      flushPara();
      closeList();
      const level = line.startsWith('###') ? 4 : 3;
      out.push(`<h${level}>${inline(line.replace(/^#{2,3}\s+/, ''))}</h${level}>`);
    } else if (/^\s*[-•]\s+/.test(line)) {
      flushPara();
      if (!list) out.push('<ul>');
      list = true;
      out.push('<li>' + inline(line.replace(/^\s*[-•]\s+/, '')) + '</li>');
    } else if (!line.trim()) {
      flushPara();
      closeList();
    } else {
      closeList();
      para.push(line);
    }
  }
  flushPara();
  closeList();
  return out.join('\n');
}

/** Bangladesh mobile number -> 01XXXXXXXXX, or '' if invalid. */
function normalizePhone(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.startsWith('880')) d = d.slice(2);
  else if (d.startsWith('88') && d.length === 13) d = d.slice(2);
  return /^01[3-9]\d{8}$/.test(d) ? d : '';
}

const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || ''));

function paginate(total, page, perPage) {
  const pages = Math.max(1, Math.ceil(total / perPage));
  const current = clamp(page, 1, pages);
  return { total, perPage, pages, page: current, offset: (current - 1) * perPage };
}

/** Build a query string from the current query merged with changes (null/'' removes a key). */
function qs(query, changes = {}) {
  const params = new URLSearchParams();
  const merged = { ...query, ...changes };
  for (const [k, v] of Object.entries(merged)) {
    if (v === undefined || v === null || v === '') continue;
    for (const item of arr(v)) params.append(k, item);
  }
  const s = params.toString();
  return s ? '?' + s : '';
}

function wantsJson(req) {
  const a = req.get('accept') || '';
  return a.includes('application/json') || req.get('x-requested-with') === 'fetch';
}

/** Safe redirect target: only same-site relative paths. */
function safeNext(v, fallback = '/') {
  const s = String(v || '');
  return /^\/(?!\/|\\)/.test(s) ? s : fallback;
}

function back(req, fallback = '/') {
  const ref = req.get('referer');
  if (ref) {
    try {
      const u = new URL(ref);
      if (u.host === req.get('host')) return u.pathname + u.search;
    } catch (_) { /* ignore */ }
  }
  return fallback;
}

function randomCode(len = 5) {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (!k || out[k] !== undefined) continue;
    try {
      out[k] = decodeURIComponent(part.slice(i + 1).trim());
    } catch (_) {
      out[k] = part.slice(i + 1).trim();
    }
  }
  return out;
}

function waLink(number, text) {
  let d = String(number || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '88' + d;
  return `https://wa.me/${d}` + (text ? `?text=${encodeURIComponent(text)}` : '');
}

module.exports = {
  toBnDigits, num, money, parseUtc, fmtDate, sqlNow, sqlDate, dhakaInputToUtc, utcToDhakaInput,
  slugify, uniqueSlug, escapeLike, arr, int, float, clamp, str, checkbox, escapeHtml, renderText,
  normalizePhone, isEmail, paginate, qs, wantsJson, safeNext, back, randomCode, parseCookies, waLink,
};
