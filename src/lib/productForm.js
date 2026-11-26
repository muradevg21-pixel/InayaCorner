'use strict';
/**
 * Product create/update logic shared by the Seller dashboard and the Admin dashboard.
 * Ownership is enforced by the callers (sellers can only pass their own product ids).
 */
const db = require('../db');
const h = require('./helpers');
const settings = require('./settings');
const catalog = require('./catalog');
const { deleteUpload } = require('./upload');

function emptyProduct() {
  return {
    id: 0, name_bn: '', name_en: '', short_desc_bn: '', short_desc_en: '', description_bn: '', description_en: '',
    category_id: '', brand: '', tags: '', sku: '', price: '', compare_price: '', stock: 0, has_variants: 0,
    status: 'active', is_featured: 0, is_trending: 0, seller_id: 0, review_note: '', images: [], variants: [],
  };
}

function loadProduct(id) {
  const p = db.get('SELECT * FROM products WHERE id = ?', id);
  if (!p) return null;
  p.images = db.all('SELECT * FROM product_images WHERE product_id = ? ORDER BY sort_order, id', id);
  p.variants = db.all('SELECT * FROM product_variants WHERE product_id = ? ORDER BY id', id);
  return p;
}

/** Parses & validates the submitted form. Returns { data, variants, errors }. */
function parse(body, i18n, { isAdmin }) {
  const { tt } = i18n;
  const errors = [];
  const data = {
    name_bn: h.str(body.name_bn, 200),
    name_en: h.str(body.name_en, 200),
    short_desc_bn: h.str(body.short_desc_bn, 400),
    short_desc_en: h.str(body.short_desc_en, 400),
    description_bn: h.str(body.description_bn, 8000),
    description_en: h.str(body.description_en, 8000),
    category_id: h.int(body.category_id, 0) || null,
    brand: h.str(body.brand, 80),
    tags: h.str(body.tags, 300),
    sku: h.str(body.sku, 60),
    price: Math.round(h.float(body.price, -1)),
    compare_price: body.compare_price ? Math.round(h.float(body.compare_price, 0)) : null,
    stock: Math.max(0, h.int(body.stock, 0)),
    has_variants: h.checkbox(body.has_variants),
  };
  if (!data.name_en) errors.push(tt('English product name is required.', 'ইংরেজি পণ্যের নাম দিন।'));
  if (!data.name_bn) errors.push(tt('Bangla product name is required.', 'বাংলা পণ্যের নাম দিন।'));
  if (!data.category_id || !catalog.categories().byId.has(data.category_id)) errors.push(tt('Please choose a category.', 'একটি ক্যাটাগরি নির্বাচন করুন।'));
  if (!(data.price > 0)) errors.push(tt('Price must be greater than 0.', 'দাম ০ এর বেশি হতে হবে।'));
  if (data.compare_price !== null && data.compare_price <= data.price) data.compare_price = null;

  const variants = [];
  if (data.has_variants) {
    const ids = h.arr(body.v_id);
    const sizes = h.arr(body.v_size);
    const colors = h.arr(body.v_color);
    const hexes = h.arr(body.v_hex);
    const prices = h.arr(body.v_price);
    const stocks = h.arr(body.v_stock);
    const n = Math.max(sizes.length, colors.length);
    for (let i = 0; i < n && i < 60; i++) {
      const size = h.str(sizes[i], 30);
      const color = h.str(colors[i], 40);
      if (!size && !color) continue;
      const hex = /^#[0-9a-f]{6}$/i.test(hexes[i] || '') ? hexes[i] : null;
      const price = prices[i] !== undefined && String(prices[i]).trim() !== '' ? Math.round(h.float(prices[i], 0)) : null;
      variants.push({ id: h.int(ids[i], 0), size: size || null, color: color || null, color_hex: hex, price: price > 0 ? price : null, stock: Math.max(0, h.int(stocks[i], 0)) });
    }
    if (!variants.length) errors.push(tt('Add at least one size/colour option, or turn off variations.', 'অন্তত একটি সাইজ/কালার অপশন যোগ করুন, অথবা ভ্যারিয়েশন বন্ধ করুন।'));
    data.stock = variants.reduce((s, v) => s + v.stock, 0);
  }

  if (isAdmin) {
    data.seller_id = h.int(body.seller_id, 0);
    data.status = ['draft', 'pending', 'active', 'inactive', 'rejected'].includes(body.status) ? body.status : 'active';
    data.is_featured = h.checkbox(body.is_featured);
    data.is_trending = h.checkbox(body.is_trending);
    data.review_note = h.str(body.review_note, 300) || null;
    const seller = db.get(
      "SELECT u.id FROM users u JOIN seller_profiles sp ON sp.user_id = u.id WHERE u.id = ? AND u.role IN ('owner','seller')",
      data.seller_id,
    );
    if (!seller) errors.push(tt('Please choose a valid shop/seller.', 'সঠিক শপ/সেলার নির্বাচন করুন।'));
  } else {
    data.publish = body.publish; // 'publish' | 'draft' | 'hide'
  }
  return { data, variants, errors };
}

/** Seller status rules: publishing may require admin approval. */
function sellerStatus(current, publish) {
  if (publish === 'draft') return 'draft';
  if (publish === 'hide') return current === 'active' || current === 'inactive' ? 'inactive' : current || 'draft';
  const needsApproval = settings.getBool('seller_product_approval');
  if (current === 'active') return 'active';
  if (current === 'inactive') return 'active';
  return needsApproval ? 'pending' : 'active';
}

function save({ id, data, variants, newImages = [], sellerId, isAdmin }) {
  return db.tx(() => {
    let productId = id;
    const fields = {
      name_bn: data.name_bn, name_en: data.name_en, short_desc_bn: data.short_desc_bn, short_desc_en: data.short_desc_en,
      description_bn: data.description_bn, description_en: data.description_en, category_id: data.category_id,
      brand: data.brand || null, tags: data.tags || null, sku: data.sku || null, price: data.price,
      compare_price: data.compare_price, stock: data.stock, has_variants: data.has_variants,
    };
    const current = id ? db.get('SELECT status, seller_id FROM products WHERE id = ?', id) : null;
    if (isAdmin) {
      Object.assign(fields, {
        seller_id: data.seller_id, status: data.status, is_featured: data.is_featured, is_trending: data.is_trending,
        review_note: data.review_note,
      });
    } else {
      fields.seller_id = sellerId;
      fields.status = sellerStatus(current && current.status, data.publish);
    }

    if (id) {
      const sets = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
      db.run(`UPDATE products SET ${sets}, updated_at = datetime('now') WHERE id = ?`, ...Object.values(fields), id);
    } else {
      fields.slug = h.uniqueSlug(db, 'products', data.name_en || data.name_bn);
      const keys = Object.keys(fields);
      const r = db.run(`INSERT INTO products (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...Object.values(fields));
      productId = r.lastInsertRowid;
    }

    // Variants: update existing (only those belonging to this product), insert new, delete removed.
    const existing = new Set(db.all('SELECT id FROM product_variants WHERE product_id = ?', productId).map((r) => r.id));
    const kept = [];
    if (data.has_variants) {
      for (const v of variants) {
        if (v.id && existing.has(v.id)) {
          db.run('UPDATE product_variants SET size = ?, color = ?, color_hex = ?, price = ?, stock = ?, is_active = 1 WHERE id = ?', v.size, v.color, v.color_hex, v.price, v.stock, v.id);
          kept.push(v.id);
        } else {
          const r = db.run('INSERT INTO product_variants (product_id, size, color, color_hex, price, stock) VALUES (?, ?, ?, ?, ?, ?)', productId, v.size, v.color, v.color_hex, v.price, v.stock);
          kept.push(r.lastInsertRowid);
        }
      }
    }
    const removed = [...existing].filter((x) => !kept.includes(x));
    for (const vid of removed) {
      const used = db.get('SELECT 1 FROM order_items WHERE variant_id = ? LIMIT 1', vid);
      if (used) db.run('UPDATE product_variants SET is_active = 0, stock = 0 WHERE id = ?', vid);
      else db.run('DELETE FROM product_variants WHERE id = ?', vid);
      db.run('DELETE FROM cart_items WHERE variant_id = ?', vid);
    }
    if (!data.has_variants) db.run('DELETE FROM cart_items WHERE product_id = ? AND variant_id != 0', productId);
    else db.run('DELETE FROM cart_items WHERE product_id = ? AND variant_id = 0', productId);

    let order = db.value('SELECT COALESCE(MAX(sort_order), -1) FROM product_images WHERE product_id = ?', productId);
    for (const url of newImages) db.run('INSERT INTO product_images (product_id, path, sort_order) VALUES (?, ?, ?)', productId, url, ++order);
    return productId;
  });
}

function deleteImage(productId, imageId) {
  const img = db.get('SELECT * FROM product_images WHERE id = ? AND product_id = ?', imageId, productId);
  if (!img) return false;
  db.run('DELETE FROM product_images WHERE id = ?', imageId);
  deleteUpload(img.path);
  return true;
}

function makePrimary(productId, imageId) {
  const img = db.get('SELECT * FROM product_images WHERE id = ? AND product_id = ?', imageId, productId);
  if (!img) return false;
  db.tx(() => {
    db.run('UPDATE product_images SET sort_order = sort_order + 1 WHERE product_id = ?', productId);
    db.run('UPDATE product_images SET sort_order = 0 WHERE id = ?', imageId);
  });
  return true;
}

/** Deletes a product if it was never ordered; otherwise hides it (keeps order history intact). */
function remove(productId) {
  const ordered = db.get('SELECT 1 FROM order_items WHERE product_id = ? LIMIT 1', productId);
  if (ordered) {
    db.run("UPDATE products SET status = 'inactive', updated_at = datetime('now') WHERE id = ?", productId);
    return 'hidden';
  }
  const images = db.all('SELECT path FROM product_images WHERE product_id = ?', productId);
  db.run('DELETE FROM products WHERE id = ?', productId);
  images.forEach((i) => deleteUpload(i.path));
  return 'deleted';
}

/** Quick inline update of price/stock from list pages. */
function quickUpdate(productId, { price, stock, variantStocks }) {
  db.tx(() => {
    const p = db.get('SELECT has_variants FROM products WHERE id = ?', productId);
    if (!p) return;
    if (price > 0) db.run("UPDATE products SET price = ?, updated_at = datetime('now') WHERE id = ?", Math.round(price), productId);
    if (p.has_variants && variantStocks) {
      for (const [vid, s] of Object.entries(variantStocks)) {
        db.run('UPDATE product_variants SET stock = ? WHERE id = ? AND product_id = ?', Math.max(0, s), vid, productId);
      }
      db.run('UPDATE products SET stock = (SELECT COALESCE(SUM(stock), 0) FROM product_variants WHERE product_id = ? AND is_active = 1) WHERE id = ?', productId, productId);
    } else if (!p.has_variants && stock !== null && stock !== undefined && stock !== '') {
      db.run("UPDATE products SET stock = ?, updated_at = datetime('now') WHERE id = ?", Math.max(0, stock), productId);
    }
  });
}

module.exports = { emptyProduct, loadProduct, parse, save, deleteImage, makePrimary, remove, quickUpdate, sellerStatus };
