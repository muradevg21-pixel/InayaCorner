'use strict';
/** Admin: products (incl. seller approvals), stock management and categories. */
const express = require('express');
const db = require('../../db');
const h = require('../../lib/helpers');
const auth = require('../../lib/auth');
const catalog = require('../../lib/catalog');
const productForm = require('../../lib/productForm');
const settings = require('../../lib/settings');
const { upload, filesOf, deleteUpload } = require('../../lib/upload');

const router = express.Router();
const D = 'layouts/dashboard';
const canProducts = auth.requirePerm('products');
const canCategories = auth.requirePerm('categories');

function shops() {
  return db.all(
    `SELECT u.id, sp.shop_name, sp.is_official FROM users u JOIN seller_profiles sp ON sp.user_id = u.id
     WHERE u.role IN ('owner','seller') ORDER BY sp.is_official DESC, sp.shop_name`,
  );
}

/* -------------------------------- Products -------------------------------- */
router.get('/products', canProducts, (req, res) => {
  const f = { q: h.str(req.query.q, 80), status: h.str(req.query.status, 20), seller: h.int(req.query.seller, 0), cat: h.int(req.query.cat, 0) };
  const where = ['1'];
  const params = [];
  if (f.q) { const l = '%' + h.escapeLike(f.q) + '%'; where.push("(p.name_en LIKE ? ESCAPE '\\' OR p.name_bn LIKE ? ESCAPE '\\' OR p.sku LIKE ? ESCAPE '\\')"); params.push(l, l, l); }
  if (f.status) { where.push('p.status = ?'); params.push(f.status); }
  if (f.seller) { where.push('p.seller_id = ?'); params.push(f.seller); }
  if (f.cat) { const ids = catalog.descendantIds(f.cat); where.push(`p.category_id IN (${ids.map(() => '?').join(',') || 'NULL'})`); params.push(...ids); }
  const total = db.value(`SELECT COUNT(*) FROM products p WHERE ${where.join(' AND ')}`, ...params);
  const pg = h.paginate(total, h.int(req.query.page, 1), 25);
  const list = db.all(
    `SELECT p.*, sp.shop_name, c.name_en AS cat_en, c.name_bn AS cat_bn,
       (SELECT path FROM product_images i WHERE i.product_id = p.id ORDER BY sort_order, id LIMIT 1) AS image,
       CASE WHEN p.has_variants = 1 THEN (SELECT COALESCE(SUM(stock),0) FROM product_variants v WHERE v.product_id = p.id AND v.is_active = 1) ELSE p.stock END AS qty
     FROM products p LEFT JOIN seller_profiles sp ON sp.user_id = p.seller_id LEFT JOIN categories c ON c.id = p.category_id
     WHERE ${where.join(' AND ')} ORDER BY CASE p.status WHEN 'pending' THEN 0 ELSE 1 END, p.id DESC LIMIT ? OFFSET ?`,
    ...params, pg.perPage, pg.offset,
  );
  res.page('admin/products', { title: req.i18n.tt('Products', 'পণ্য'), section: 'products', list, pg, f, shops: shops(), categories: catalog.categoryOptions() }, D);
});

function formPage(req, res, { product, errors = [], status = 200 }) {
  res.status(status);
  res.page('dashboard/product-form', {
    title: product.id ? req.i18n.tt('Edit product', 'পণ্য সম্পাদনা') : req.i18n.tt('Add product', 'পণ্য যোগ করুন'),
    section: 'products',
    product,
    errors,
    isAdmin: true,
    shops: shops(),
    categories: catalog.categoryOptions(),
    action: product.id ? `/admin/products/${product.id}` : '/admin/products',
    base: '/admin/products',
  }, D);
}

const productUpload = upload('products', [{ name: 'images', maxCount: 8 }]);

router.get('/products/new', canProducts, (req, res) => {
  const official = db.get('SELECT user_id FROM seller_profiles WHERE is_official = 1 LIMIT 1');
  formPage(req, res, { product: { ...productForm.emptyProduct(), seller_id: official ? official.user_id : 0 } });
});

router.post('/products', canProducts, productUpload, (req, res) => {
  const { data, variants, errors } = productForm.parse(req.body, req.i18n, { isAdmin: true });
  const images = filesOf(req, 'images');
  if (errors.length) {
    images.forEach(deleteUpload);
    return formPage(req, res, { product: { ...productForm.emptyProduct(), ...data, variants, images: [] }, errors, status: 422 });
  }
  const id = productForm.save({ id: 0, data, variants, newImages: images, isAdmin: true });
  auth.audit(req, 'product.create', 'product', id);
  res.flash('success', req.i18n.tt('Product created.', 'পণ্য তৈরি হয়েছে।'));
  res.redirect(`/admin/products/${id}/edit`);
});

router.get('/products/:id/edit', canProducts, (req, res, next) => {
  const p = productForm.loadProduct(h.int(req.params.id, 0));
  if (!p) return next();
  formPage(req, res, { product: p });
});

router.post('/products/:id', canProducts, productUpload, (req, res, next) => {
  const existing = productForm.loadProduct(h.int(req.params.id, 0));
  const images = filesOf(req, 'images');
  if (!existing) { images.forEach(deleteUpload); return next(); }
  const { data, variants, errors } = productForm.parse(req.body, req.i18n, { isAdmin: true });
  if (errors.length) {
    images.forEach(deleteUpload);
    return formPage(req, res, { product: { ...existing, ...data, variants, id: existing.id }, errors, status: 422 });
  }
  productForm.save({ id: existing.id, data, variants, newImages: images, isAdmin: true });
  auth.audit(req, 'product.update', 'product', existing.id, { status: data.status });
  res.flash('success', req.i18n.tt('Product updated.', 'পণ্য আপডেট হয়েছে।'));
  res.redirect(`/admin/products/${existing.id}/edit`);
});

router.post('/products/:id/status', canProducts, (req, res) => {
  const status = ['active', 'inactive', 'rejected', 'pending', 'draft'].includes(req.body.status) ? req.body.status : null;
  const id = h.int(req.params.id, 0);
  if (status) {
    db.run("UPDATE products SET status = ?, review_note = ?, updated_at = datetime('now') WHERE id = ?", status, h.str(req.body.note, 300) || null, id);
    auth.audit(req, 'product.status', 'product', id, status);
    res.flash('success', req.i18n.tt('Product status updated.', 'পণ্যের স্ট্যাটাস আপডেট হয়েছে।'));
  }
  res.redirect(h.back(req, '/admin/products'));
});

router.post('/products/:id/delete', canProducts, (req, res) => {
  const id = h.int(req.params.id, 0);
  if (db.get('SELECT id FROM products WHERE id = ?', id)) {
    const result = productForm.remove(id);
    auth.audit(req, 'product.delete', 'product', id, result);
    res.flash('info', result === 'hidden'
      ? req.i18n.tt('This product has orders, so it was hidden instead of deleted.', 'এই পণ্যের অর্ডার থাকায় এটি মুছে না ফেলে লুকানো হয়েছে।')
      : req.i18n.tt('Product deleted.', 'পণ্য মুছে ফেলা হয়েছে।'));
  }
  res.redirect('/admin/products');
});

router.post('/products/:id/images/:imageId/delete', canProducts, (req, res) => {
  productForm.deleteImage(h.int(req.params.id, 0), h.int(req.params.imageId, 0));
  res.redirect(`/admin/products/${h.int(req.params.id, 0)}/edit#images`);
});

router.post('/products/:id/images/:imageId/primary', canProducts, (req, res) => {
  productForm.makePrimary(h.int(req.params.id, 0), h.int(req.params.imageId, 0));
  res.redirect(`/admin/products/${h.int(req.params.id, 0)}/edit#images`);
});

/* ---------------------------------- Stock --------------------------------- */
router.get('/stock', canProducts, (req, res) => {
  const low = req.query.low === '1';
  const q = h.str(req.query.q, 80);
  const threshold = settings.getNum('low_stock_threshold', 5);
  const where = ["p.status IN ('active','pending','inactive')"];
  const params = [];
  if (q) { const l = '%' + h.escapeLike(q) + '%'; where.push("(p.name_en LIKE ? ESCAPE '\\' OR p.name_bn LIKE ? ESCAPE '\\' OR p.sku LIKE ? ESCAPE '\\')"); params.push(l, l, l); }
  const qtyExpr = 'CASE WHEN p.has_variants = 1 THEN (SELECT COALESCE(SUM(stock),0) FROM product_variants v WHERE v.product_id = p.id AND v.is_active = 1) ELSE p.stock END';
  if (low) { where.push(`${qtyExpr} <= ?`); params.push(threshold); }
  const total = db.value(`SELECT COUNT(*) FROM products p WHERE ${where.join(' AND ')}`, ...params);
  const pg = h.paginate(total, h.int(req.query.page, 1), 30);
  const list = db.all(
    `SELECT p.id, p.name_bn, p.name_en, p.sku, p.price, p.has_variants, p.status, sp.shop_name, ${qtyExpr} AS qty,
       (SELECT path FROM product_images i WHERE i.product_id = p.id ORDER BY sort_order, id LIMIT 1) AS image
     FROM products p LEFT JOIN seller_profiles sp ON sp.user_id = p.seller_id WHERE ${where.join(' AND ')}
     ORDER BY qty ASC, p.id DESC LIMIT ? OFFSET ?`,
    ...params, pg.perPage, pg.offset,
  );
  for (const p of list) if (p.has_variants) p.variants = db.all('SELECT * FROM product_variants WHERE product_id = ? AND is_active = 1 ORDER BY id', p.id);
  res.page('admin/stock', { title: req.i18n.tt('Price & stock', 'দাম ও স্টক'), section: 'stock', list, pg, low, q, threshold }, D);
});

router.post('/stock/:id', canProducts, (req, res) => {
  const variantStocks = {};
  for (const [k, v] of Object.entries(req.body)) {
    const m = k.match(/^vstock_(\d+)$/);
    if (m) variantStocks[m[1]] = h.int(v, 0);
  }
  productForm.quickUpdate(h.int(req.params.id, 0), { price: h.float(req.body.price, 0), stock: req.body.stock === undefined ? null : h.int(req.body.stock, 0), variantStocks });
  auth.audit(req, 'stock.update', 'product', h.int(req.params.id, 0));
  res.flash('success', req.i18n.tt('Price & stock updated.', 'দাম ও স্টক আপডেট হয়েছে।'));
  res.redirect(h.back(req, '/admin/stock'));
});

/* ------------------------------- Categories ------------------------------- */
router.get('/categories', canCategories, (req, res) => {
  const counts = Object.fromEntries(db.all('SELECT category_id, COUNT(*) AS n FROM products GROUP BY category_id').map((r) => [r.category_id, r.n]));
  res.page('admin/categories', { title: req.i18n.tt('Categories', 'ক্যাটাগরি'), section: 'categories', tree: catalog.categories().roots, counts }, D);
});

function categoryForm(req, res, { cat, errors = [], status = 200 }) {
  res.status(status);
  const exclude = cat.id ? new Set(catalog.descendantIds(cat.id)) : new Set();
  res.page('admin/category-form', {
    title: cat.id ? req.i18n.tt('Edit category', 'ক্যাটাগরি সম্পাদনা') : req.i18n.tt('Add category', 'ক্যাটাগরি যোগ করুন'),
    section: 'categories',
    cat,
    errors,
    parents: catalog.categoryOptions().filter((c) => !exclude.has(c.id)),
  }, D);
}

const catUpload = upload('categories', [{ name: 'image', maxCount: 1 }]);

function parseCategory(req) {
  const { tt } = req.i18n;
  const b = req.body;
  const c = {
    name_bn: h.str(b.name_bn, 80), name_en: h.str(b.name_en, 80), slug: h.str(b.slug, 80),
    description_bn: h.str(b.description_bn, 500), description_en: h.str(b.description_en, 500),
    parent_id: h.int(b.parent_id, 0) || null, sort_order: h.int(b.sort_order, 0),
    is_featured: h.checkbox(b.is_featured), is_active: h.checkbox(b.is_active),
  };
  const errors = [];
  if (!c.name_bn || !c.name_en) errors.push(tt('Category name is required in both languages.', 'দুই ভাষাতেই ক্যাটাগরির নাম দিন।'));
  return { c, errors };
}

router.get('/categories/new', canCategories, (req, res) => categoryForm(req, res, { cat: { id: 0, is_active: 1, sort_order: 0, parent_id: h.int(req.query.parent, 0) || null } }));

router.post('/categories', canCategories, catUpload, (req, res) => {
  const { c, errors } = parseCategory(req);
  const image = filesOf(req, 'image')[0];
  if (errors.length) { if (image) deleteUpload(image); return categoryForm(req, res, { cat: { id: 0, ...c }, errors, status: 422 }); }
  const slug = h.uniqueSlug(db, 'categories', c.slug || c.name_en);
  const r = db.run(
    `INSERT INTO categories (parent_id, slug, name_bn, name_en, description_bn, description_en, image, sort_order, is_featured, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    c.parent_id, slug, c.name_bn, c.name_en, c.description_bn, c.description_en, image || null, c.sort_order, c.is_featured, c.is_active,
  );
  catalog.invalidateCategories();
  auth.audit(req, 'category.create', 'category', r.lastInsertRowid);
  res.flash('success', req.i18n.tt('Category created.', 'ক্যাটাগরি তৈরি হয়েছে।'));
  res.redirect('/admin/categories');
});

router.get('/categories/:id/edit', canCategories, (req, res, next) => {
  const cat = db.get('SELECT * FROM categories WHERE id = ?', h.int(req.params.id, 0));
  if (!cat) return next();
  categoryForm(req, res, { cat });
});

router.post('/categories/:id', canCategories, catUpload, (req, res, next) => {
  const existing = db.get('SELECT * FROM categories WHERE id = ?', h.int(req.params.id, 0));
  const image = filesOf(req, 'image')[0];
  if (!existing) { if (image) deleteUpload(image); return next(); }
  const { c, errors } = parseCategory(req);
  if (c.parent_id && catalog.descendantIds(existing.id).includes(c.parent_id)) c.parent_id = existing.parent_id;
  if (errors.length) { if (image) deleteUpload(image); return categoryForm(req, res, { cat: { ...existing, ...c }, errors, status: 422 }); }
  const slug = h.uniqueSlug(db, 'categories', c.slug || existing.slug, existing.id);
  if (image && existing.image) deleteUpload(existing.image);
  db.run(
    `UPDATE categories SET parent_id = ?, slug = ?, name_bn = ?, name_en = ?, description_bn = ?, description_en = ?,
       image = COALESCE(?, image), sort_order = ?, is_featured = ?, is_active = ? WHERE id = ?`,
    c.parent_id, slug, c.name_bn, c.name_en, c.description_bn, c.description_en, image || null, c.sort_order, c.is_featured, c.is_active, existing.id,
  );
  catalog.invalidateCategories();
  auth.audit(req, 'category.update', 'category', existing.id);
  res.flash('success', req.i18n.tt('Category updated.', 'ক্যাটাগরি আপডেট হয়েছে।'));
  res.redirect('/admin/categories');
});

router.post('/categories/:id/move', canCategories, (req, res) => {
  const cat = db.get('SELECT * FROM categories WHERE id = ?', h.int(req.params.id, 0));
  if (cat) {
    const siblings = db.all('SELECT id FROM categories WHERE parent_id IS ? ORDER BY sort_order, id', cat.parent_id);
    const i = siblings.findIndex((s) => s.id === cat.id);
    const j = req.body.dir === 'up' ? i - 1 : i + 1;
    if (j >= 0 && j < siblings.length) {
      [siblings[i], siblings[j]] = [siblings[j], siblings[i]];
      db.tx(() => siblings.forEach((s, idx) => db.run('UPDATE categories SET sort_order = ? WHERE id = ?', idx, s.id)));
      catalog.invalidateCategories();
    }
  }
  res.redirect('/admin/categories');
});

router.post('/categories/:id/delete', canCategories, (req, res) => {
  const { tt } = req.i18n;
  const cat = db.get('SELECT * FROM categories WHERE id = ?', h.int(req.params.id, 0));
  if (cat) {
    const children = db.value('SELECT COUNT(*) FROM categories WHERE parent_id = ?', cat.id);
    const products = db.value('SELECT COUNT(*) FROM products WHERE category_id = ?', cat.id);
    if (children || products) {
      res.flash('error', tt('Move or delete its subcategories and products first.', 'আগে এর সাব-ক্যাটাগরি ও পণ্যগুলো সরান বা মুছুন।'));
    } else {
      db.run('DELETE FROM categories WHERE id = ?', cat.id);
      if (cat.image) deleteUpload(cat.image);
      catalog.invalidateCategories();
      auth.audit(req, 'category.delete', 'category', cat.id, cat.name_en);
      res.flash('info', tt('Category deleted.', 'ক্যাটাগরি মুছে ফেলা হয়েছে।'));
    }
  }
  res.redirect('/admin/categories');
});

module.exports = router;
