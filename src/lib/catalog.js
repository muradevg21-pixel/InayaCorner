'use strict';
/**
 * Catalogue queries: category tree (cached), product listing with search / filters / sorting,
 * effective prices (flash-sale aware, computed in SQL) and product details.
 */
const db = require('../db');
const h = require('./helpers');

/* ----------------------------- Categories ----------------------------- */
let catCache = null;

function categories() {
  if (!catCache) {
    const rows = db.all('SELECT * FROM categories ORDER BY sort_order, id');
    const byId = new Map(rows.map((r) => [r.id, { ...r, children: [] }]));
    const roots = [];
    for (const c of byId.values()) {
      if (c.parent_id && byId.has(c.parent_id)) byId.get(c.parent_id).children.push(c);
      else roots.push(c);
    }
    catCache = { rows, byId, roots };
  }
  return catCache;
}

function invalidateCategories() {
  catCache = null;
}

/** Active categories as a tree (inactive branches removed). */
function activeTree() {
  const strip = (list) => list.filter((c) => c.is_active).map((c) => ({ ...c, children: strip(c.children) }));
  return strip(categories().roots);
}

function descendantIds(id) {
  const { byId } = categories();
  const out = [];
  const walk = (cid) => {
    const c = byId.get(cid);
    if (!c) return;
    out.push(c.id);
    c.children.forEach((ch) => walk(ch.id));
  };
  walk(Number(id));
  return out;
}

function categoryPath(id) {
  const { byId } = categories();
  const path = [];
  let c = byId.get(Number(id));
  let guard = 0;
  while (c && guard++ < 10) {
    path.unshift(c);
    c = c.parent_id ? byId.get(c.parent_id) : null;
  }
  return path;
}

/** Flat list with indentation info, for <select> menus in dashboards. */
function categoryOptions() {
  const out = [];
  const walk = (list, depth) => list.forEach((c) => {
    out.push({ id: c.id, name_en: c.name_en, name_bn: c.name_bn, depth, is_active: c.is_active });
    walk(c.children, depth + 1);
  });
  walk(categories().roots, 0);
  return out;
}

/* ------------------------------ Products ------------------------------ */
const LIST_SELECT = `
SELECT p.id, p.slug, p.name_bn, p.name_en, p.price, p.compare_price, p.has_variants, p.stock,
       p.rating_avg, p.rating_count, p.sold_count, p.view_count, p.created_at, p.is_featured, p.is_trending,
       p.seller_id, p.category_id, p.status, p.brand,
       (SELECT path FROM product_images i WHERE i.product_id = p.id ORDER BY i.sort_order, i.id LIMIT 1) AS image,
       (SELECT path FROM product_images i WHERE i.product_id = p.id ORDER BY i.sort_order, i.id LIMIT 1 OFFSET 1) AS image2,
       CASE WHEN p.has_variants = 1
            THEN (SELECT COALESCE(SUM(v.stock), 0) FROM product_variants v WHERE v.product_id = p.id AND v.is_active = 1)
            ELSE p.stock END AS total_stock,
       f.flash_pct, f.flash_ends, f.flash_limit, f.flash_sold, f.flash_item_id,
       CASE WHEN f.flash_pct IS NOT NULL THEN ROUND(p.price * (100 - f.flash_pct) / 100.0) ELSE p.price END AS eff_price,
       sp.shop_name, sp.shop_slug, sp.is_official
FROM products p
JOIN users su ON su.id = p.seller_id AND su.status = 'active'
LEFT JOIN seller_profiles sp ON sp.user_id = p.seller_id
LEFT JOIN categories c ON c.id = p.category_id
LEFT JOIN v_active_flash f ON f.product_id = p.id`;

const VISIBLE = `p.status = 'active' AND (sp.status IS NULL OR sp.status = 'active') AND (c.id IS NULL OR c.is_active = 1)`;

const SORTS = {
  newest: 'p.created_at DESC, p.id DESC',
  popular: 'p.sold_count DESC, p.view_count DESC, p.id DESC',
  price_asc: 'eff_price ASC, p.id DESC',
  price_desc: 'eff_price DESC, p.id DESC',
  rating: 'p.rating_avg DESC, p.rating_count DESC, p.id DESC',
  trending: 'p.is_trending DESC, p.view_count DESC, p.sold_count DESC, p.id DESC',
  featured: 'p.is_featured DESC, p.rating_avg DESC, p.sold_count DESC, p.id DESC',
  discount: '((MAX(p.price, COALESCE(p.compare_price, 0)) - eff_price) * 1.0 / MAX(p.price, COALESCE(p.compare_price, 0), 1)) DESC, p.id DESC',
};

function decorate(r, lang) {
  if (!r) return null;
  const price = Math.round(r.eff_price ?? r.price);
  const compareBase = Math.max(Number(r.price) || 0, Number(r.compare_price) || 0);
  const compare = compareBase > price ? Math.round(compareBase) : null;
  const ageDays = (Date.now() - (h.parseUtc(r.created_at)?.getTime() || 0)) / 86400000;
  return {
    id: r.id,
    slug: r.slug,
    url: '/p/' + r.slug,
    name: lang === 'bn' ? r.name_bn || r.name_en : r.name_en || r.name_bn,
    name_bn: r.name_bn,
    name_en: r.name_en,
    image: r.image || '/img/placeholder.svg',
    image2: r.image2 || null,
    price,
    basePrice: Math.round(r.price),
    compare,
    discount: compare ? Math.round(((compare - price) / compare) * 100) : 0,
    rating: Number(r.rating_avg) || 0,
    ratingCount: r.rating_count || 0,
    sold: r.sold_count || 0,
    hasVariants: !!r.has_variants,
    stock: r.total_stock || 0,
    inStock: (r.total_stock || 0) > 0,
    isNew: ageDays <= 30,
    flash: r.flash_pct ? { pct: r.flash_pct, ends: r.flash_ends, limit: r.flash_limit, sold: r.flash_sold, itemId: r.flash_item_id } : null,
    shopName: r.shop_name,
    shopSlug: r.shop_slug,
    official: !!r.is_official,
    sellerId: r.seller_id,
    categoryId: r.category_id,
  };
}

function buildWhere(o) {
  const where = [VISIBLE];
  const params = [];
  if (o.categoryId) {
    const ids = descendantIds(o.categoryId);
    if (ids.length) {
      where.push(`p.category_id IN (${ids.map(() => '?').join(',')})`);
      params.push(...ids);
    }
  }
  if (o.q) {
    const terms = String(o.q).trim().split(/\s+/).filter(Boolean).slice(0, 6);
    for (const term of terms) {
      const like = '%' + h.escapeLike(term) + '%';
      where.push(`(p.name_en LIKE ? ESCAPE '\\' OR p.name_bn LIKE ? ESCAPE '\\' OR p.tags LIKE ? ESCAPE '\\' OR p.brand LIKE ? ESCAPE '\\' OR c.name_en LIKE ? ESCAPE '\\' OR c.name_bn LIKE ? ESCAPE '\\')`);
      params.push(like, like, like, like, like, like);
    }
  }
  if (o.min > 0) { where.push('eff_price >= ?'); params.push(o.min); }
  if (o.max > 0) { where.push('eff_price <= ?'); params.push(o.max); }
  if (o.sellerId) { where.push('p.seller_id = ?'); params.push(o.sellerId); }
  if (o.onSale) where.push('(f.flash_pct IS NOT NULL OR (p.compare_price IS NOT NULL AND p.compare_price > p.price))');
  if (o.inStock) where.push('total_stock > 0');
  if (o.rating > 0) { where.push('p.rating_avg >= ?'); params.push(o.rating); }
  if (o.flashOnly) where.push('f.flash_pct IS NOT NULL');
  if (o.featured) where.push('p.is_featured = 1');
  if (o.ids) {
    if (!o.ids.length) where.push('0');
    else { where.push(`p.id IN (${o.ids.map(() => '?').join(',')})`); params.push(...o.ids); }
  }
  if (o.excludeIds && o.excludeIds.length) {
    where.push(`p.id NOT IN (${o.excludeIds.map(() => '?').join(',')})`);
    params.push(...o.excludeIds);
  }
  if (o.categoryIds && o.categoryIds.length) {
    where.push(`p.category_id IN (${o.categoryIds.map(() => '?').join(',')})`);
    params.push(...o.categoryIds);
  }
  return { sql: where.join(' AND '), params };
}

/** Paginated listing. Returns { items, total, page, pages }. */
function listProducts(o = {}) {
  const lang = o.lang || 'bn';
  const perPage = h.clamp(o.perPage || 20, 1, 60);
  const { sql, params } = buildWhere(o);
  const order = SORTS[o.sort] || SORTS.newest;
  if (o.limit) {
    const rows = db.all(`${LIST_SELECT} WHERE ${sql} ORDER BY ${order} LIMIT ?`, ...params, o.limit);
    return rows.map((r) => decorate(r, lang));
  }
  const total = db.value(`SELECT COUNT(*) AS n FROM (${LIST_SELECT} WHERE ${sql})`, ...params) || 0;
  const pg = h.paginate(total, h.int(o.page, 1), perPage);
  const rows = db.all(`${LIST_SELECT} WHERE ${sql} ORDER BY ${order} LIMIT ? OFFSET ?`, ...params, perPage, pg.offset);
  return { items: rows.map((r) => decorate(r, lang)), ...pg };
}

/** Raw listing row for one visible product (used by cart & checkout for authoritative prices). */
function visibleProductRow(id) {
  return db.get(`${LIST_SELECT} WHERE ${VISIBLE} AND p.id = ?`, id);
}

/** Full product for the details page. `preview` lets staff / the owning seller see hidden products. */
function productDetails(slug, { lang, preview = null } = {}) {
  let row = db.get(`${LIST_SELECT} WHERE ${VISIBLE} AND p.slug = ?`, slug);
  let hidden = false;
  if (!row && preview) {
    row = db.get(`${LIST_SELECT} WHERE p.slug = ?`, slug);
    if (row && !(preview.role === 'owner' || preview.role === 'admin' || preview.id === row.seller_id)) row = null;
    hidden = !!row;
  }
  if (!row) return null;
  const full = db.get('SELECT * FROM products WHERE id = ?', row.id);
  const p = decorate(row, lang);
  p.hidden = hidden;
  p.raw = full;
  p.images = db.all('SELECT id, path FROM product_images WHERE product_id = ? ORDER BY sort_order, id', row.id).map((i) => i.path);
  if (!p.images.length) p.images = ['/img/placeholder.svg'];
  p.variants = row.has_variants
    ? db.all('SELECT id, size, color, color_hex, price, stock FROM product_variants WHERE product_id = ? AND is_active = 1 ORDER BY id', row.id)
        .map((v) => ({ ...v, unitPrice: unitPrice(row, v) }))
    : [];
  p.category = row.category_id ? categories().byId.get(row.category_id) : null;
  p.seller = db.get(
    'SELECT sp.shop_name, sp.shop_slug, sp.is_official, sp.logo FROM seller_profiles sp WHERE sp.user_id = ?',
    row.seller_id,
  );
  return p;
}

/** Authoritative unit price for a product row (+ optional variant), flash-sale aware. */
function unitPrice(row, variant) {
  const base = variant && variant.price !== null && variant.price !== undefined && variant.price !== '' ? Number(variant.price) : Number(row.price);
  if (row.flash_pct) return Math.round((base * (100 - row.flash_pct)) / 100);
  return Math.round(base);
}

function variantLabel(v, i18n) {
  if (!v) return '';
  const parts = [];
  if (v.color) parts.push(i18n ? i18n.colorLabel(v.color) : v.color);
  if (v.size) parts.push(v.size);
  return parts.join(' / ');
}

/** Running flash sale (for the homepage countdown). */
function currentFlashSale() {
  return db.get(
    `SELECT * FROM flash_sales WHERE is_active = 1 AND starts_at <= datetime('now') AND ends_at > datetime('now')
     ORDER BY ends_at ASC LIMIT 1`,
  );
}

function featuredCategories() {
  return db.all('SELECT * FROM categories WHERE is_active = 1 AND is_featured = 1 ORDER BY sort_order, id LIMIT 14');
}

/** Recalculate a product's rating from approved reviews. */
function refreshRating(productId) {
  db.run(
    `UPDATE products SET
       rating_avg = COALESCE((SELECT ROUND(AVG(rating), 2) FROM reviews WHERE product_id = ? AND status = 'approved'), 0),
       rating_count = (SELECT COUNT(*) FROM reviews WHERE product_id = ? AND status = 'approved')
     WHERE id = ?`,
    productId, productId, productId,
  );
}

/** "Recommended for you": categories of recently viewed products, then featured/top rated. */
function recommendations(viewedIds, lang, limit = 10) {
  const viewed = (viewedIds || []).slice(0, 12);
  let items = [];
  if (viewed.length) {
    const cats = db.all(
      `SELECT DISTINCT category_id FROM products WHERE id IN (${viewed.map(() => '?').join(',')}) AND category_id IS NOT NULL`,
      ...viewed,
    ).map((r) => r.category_id);
    if (cats.length) items = listProducts({ lang, categoryIds: cats, excludeIds: viewed, sort: 'rating', limit });
  }
  if (items.length < limit) {
    const more = listProducts({ lang, excludeIds: [...viewed, ...items.map((i) => i.id)], sort: 'featured', limit: limit - items.length });
    items = items.concat(more);
  }
  return items;
}

module.exports = {
  categories, invalidateCategories, activeTree, descendantIds, categoryPath, categoryOptions,
  listProducts, decorate, visibleProductRow, productDetails, unitPrice, variantLabel,
  currentFlashSale, featuredCategories, refreshRating, recommendations, SORTS,
};
