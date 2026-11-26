'use strict';
/**
 * Shopping cart. Guests keep their cart in the session; signed-in customers in the database
 * (so it follows them across devices). The guest cart is merged into the account on login.
 * Prices are ALWAYS recalculated on the server from the database.
 */
const db = require('../db');
const catalog = require('./catalog');

const MAX_QTY = 20;

function rawItems(req) {
  if (req.user) {
    return db.all('SELECT product_id AS p, variant_id AS v, quantity AS q FROM cart_items WHERE user_id = ? ORDER BY id', req.user.id);
  }
  return Array.isArray(req.session.cart) ? req.session.cart : [];
}

function count(req) {
  if (req.user) return db.value('SELECT COALESCE(SUM(quantity), 0) FROM cart_items WHERE user_id = ?', req.user.id) || 0;
  return rawItems(req).reduce((s, i) => s + (Number(i.q) || 0), 0);
}

/** Validates product/variant and returns { row, variant, stock } or an error key. */
function check(productId, variantId) {
  const row = catalog.visibleProductRow(productId);
  if (!row) return { error: 'unavailable' };
  let variant = null;
  if (row.has_variants) {
    if (!variantId) return { error: 'choose_variant', row };
    variant = db.get('SELECT * FROM product_variants WHERE id = ? AND product_id = ? AND is_active = 1', variantId, productId);
    if (!variant) return { error: 'choose_variant', row };
  } else if (variantId) {
    return { error: 'unavailable' };
  }
  const stock = variant ? variant.stock : row.stock;
  return { row, variant, stock };
}

function setGuest(req, items) {
  req.session.cart = items.map((i) => ({ p: Number(i.p), v: Number(i.v) || 0, q: Number(i.q) }));
}

/** Adds qty; returns { ok, error?, quantity } */
function add(req, productId, variantId, qty) {
  productId = Number(productId);
  variantId = Number(variantId) || 0;
  qty = Math.max(1, Math.min(MAX_QTY, Number(qty) || 1));
  const c = check(productId, variantId);
  if (c.error) return { ok: false, error: c.error, row: c.row };
  if (c.stock <= 0) return { ok: false, error: 'out_of_stock' };
  const items = rawItems(req);
  const existing = items.find((i) => Number(i.p) === productId && (Number(i.v) || 0) === variantId);
  const newQty = Math.min((existing ? Number(existing.q) : 0) + qty, c.stock, MAX_QTY);
  if (req.user) {
    db.run(
      `INSERT INTO cart_items (user_id, product_id, variant_id, quantity) VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, product_id, variant_id) DO UPDATE SET quantity = excluded.quantity`,
      req.user.id, productId, variantId, newQty,
    );
  } else {
    if (existing) existing.q = newQty;
    else items.push({ p: productId, v: variantId, q: newQty });
    setGuest(req, items);
  }
  return { ok: true, quantity: newQty, limited: existing ? Number(existing.q) + qty > newQty : qty > newQty };
}

function setQty(req, productId, variantId, qty) {
  productId = Number(productId);
  variantId = Number(variantId) || 0;
  qty = Number(qty) || 0;
  if (qty <= 0) return remove(req, productId, variantId);
  const c = check(productId, variantId);
  const max = c.error ? 0 : Math.min(c.stock, MAX_QTY);
  if (max <= 0) return remove(req, productId, variantId);
  qty = Math.min(qty, max);
  if (req.user) {
    db.run('UPDATE cart_items SET quantity = ? WHERE user_id = ? AND product_id = ? AND variant_id = ?', qty, req.user.id, productId, variantId);
  } else {
    const items = rawItems(req);
    const it = items.find((i) => Number(i.p) === productId && (Number(i.v) || 0) === variantId);
    if (it) it.q = qty;
    setGuest(req, items);
  }
  return { ok: true, quantity: qty };
}

function remove(req, productId, variantId) {
  productId = Number(productId);
  variantId = Number(variantId) || 0;
  if (req.user) {
    db.run('DELETE FROM cart_items WHERE user_id = ? AND product_id = ? AND variant_id = ?', req.user.id, productId, variantId);
  } else {
    setGuest(req, rawItems(req).filter((i) => !(Number(i.p) === productId && (Number(i.v) || 0) === variantId)));
  }
  return { ok: true, quantity: 0 };
}

function clear(req) {
  if (req.user) db.run('DELETE FROM cart_items WHERE user_id = ?', req.user.id);
  else req.session.cart = [];
}

/** Merge a guest cart into a user's saved cart after login. */
function mergeGuestCart(userId, guestItems) {
  if (!Array.isArray(guestItems) || !guestItems.length) return;
  db.tx(() => {
    for (const i of guestItems) {
      const p = Number(i.p);
      const v = Number(i.v) || 0;
      const q = Math.max(1, Math.min(MAX_QTY, Number(i.q) || 1));
      if (!db.get('SELECT id FROM products WHERE id = ?', p)) continue;
      db.run(
        `INSERT INTO cart_items (user_id, product_id, variant_id, quantity) VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, product_id, variant_id) DO UPDATE SET quantity = MIN(?, MAX(quantity, excluded.quantity))`,
        userId, p, v, q, MAX_QTY,
      );
    }
  });
}

/**
 * Detailed cart with authoritative prices & availability.
 * Returns { items, subtotal, count, hasIssues }.
 */
function load(req, i18n) {
  const lang = i18n.lang;
  const items = [];
  let subtotal = 0;
  let cnt = 0;
  let hasIssues = false;
  for (const it of rawItems(req)) {
    const productId = Number(it.p);
    const variantId = Number(it.v) || 0;
    const qty = Number(it.q) || 0;
    const c = check(productId, variantId);
    if (c.error && !c.row) {
      // Product removed/hidden: show it as unavailable if we can still find its name.
      const p = db.get('SELECT id, slug, name_bn, name_en FROM products WHERE id = ?', productId);
      if (p) {
        items.push({ productId, variantId, slug: p.slug, name: lang === 'bn' ? p.name_bn : p.name_en, image: '/img/placeholder.svg', qty, unitPrice: 0, lineTotal: 0, available: false, maxQty: 0, issue: 'unavailable' });
        hasIssues = true;
      }
      continue;
    }
    const row = c.row;
    const d = catalog.decorate(row, lang);
    const price = catalog.unitPrice(row, c.variant);
    const stock = c.error ? 0 : c.stock;
    const available = !c.error && stock > 0;
    const finalQty = available ? Math.min(qty, stock, MAX_QTY) : qty;
    let issue = null;
    if (!available) issue = c.error === 'choose_variant' ? 'unavailable' : 'out_of_stock';
    else if (finalQty < qty) issue = 'reduced';
    if (issue) hasIssues = true;
    const lineTotal = available ? price * finalQty : 0;
    const compareBase = c.variant && c.variant.price ? Math.max(Number(c.variant.price), Number(row.compare_price) || 0) : Math.max(Number(row.price), Number(row.compare_price) || 0);
    items.push({
      productId,
      variantId,
      slug: row.slug,
      url: d.url,
      name: d.name,
      name_bn: row.name_bn,
      name_en: row.name_en,
      image: d.image,
      variant: c.variant,
      variantLabel: catalog.variantLabel(c.variant, i18n),
      variantLabelRaw: catalog.variantLabel(c.variant),
      unitPrice: price,
      compare: compareBase > price ? Math.round(compareBase) : null,
      qty: finalQty,
      lineTotal,
      available,
      maxQty: Math.min(stock, MAX_QTY),
      stock,
      issue,
      sellerId: row.seller_id,
      flashItemId: row.flash_pct ? row.flash_item_id : null,
      flashPct: row.flash_pct || null,
    });
    if (available) {
      subtotal += lineTotal;
      cnt += finalQty;
    }
  }
  return { items, subtotal, count: cnt, hasIssues };
}

module.exports = { MAX_QTY, rawItems, count, add, setQty, remove, clear, mergeGuestCart, load };
