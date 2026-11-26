'use strict';
/** Detects and removes demo data (sample sellers, customers, products, orders, reviews, coupons, flash sale). */
const db = require('../db');
const catalog = require('./catalog');

function hasDemoData() {
  return Boolean(
    db.value('SELECT COUNT(*) FROM users WHERE is_demo = 1') ||
    db.value('SELECT COUNT(*) FROM products WHERE is_demo = 1') ||
    db.value('SELECT COUNT(*) FROM coupons WHERE is_demo = 1') ||
    db.value('SELECT COUNT(*) FROM flash_sales WHERE is_demo = 1'),
  );
}

function removeDemoData() {
  const summary = { orders: 0, products: 0, hidden: 0, users: 0 };
  db.tx(() => {
    const demoUsers = db.all('SELECT id FROM users WHERE is_demo = 1').map((r) => r.id);
    const inList = (ids) => ids.map(() => '?').join(',') || 'NULL';
    if (demoUsers.length) {
      summary.orders = db.run(`DELETE FROM orders WHERE user_id IN (${inList(demoUsers)})`, ...demoUsers).changes;
      db.run(`DELETE FROM reviews WHERE user_id IN (${inList(demoUsers)})`, ...demoUsers);
    }
    const products = db.all(
      `SELECT id FROM products WHERE is_demo = 1 OR seller_id IN (${inList(demoUsers)})`,
      ...demoUsers,
    ).map((r) => r.id);
    for (const id of products) {
      if (db.get('SELECT 1 FROM order_items WHERE product_id = ? LIMIT 1', id)) {
        db.run("UPDATE products SET status = 'inactive', is_demo = 0 WHERE id = ?", id);
        summary.hidden++;
      } else {
        db.run('DELETE FROM products WHERE id = ?', id);
        summary.products++;
      }
    }
    db.run('DELETE FROM coupons WHERE is_demo = 1');
    db.run('DELETE FROM flash_sales WHERE is_demo = 1');
    for (const id of demoUsers) {
      db.run('DELETE FROM sessions WHERE sess LIKE ? OR sess LIKE ?', `%"userId":${id},%`, `%"userId":${id}}%`);
      if (db.get('SELECT 1 FROM products WHERE seller_id = ? LIMIT 1', id)) {
        db.run("UPDATE users SET status = 'blocked', is_demo = 0 WHERE id = ?", id);
        db.run("UPDATE seller_profiles SET status = 'suspended' WHERE user_id = ?", id);
      } else {
        db.run('DELETE FROM users WHERE id = ?', id);
        summary.users++;
      }
    }
    for (const r of db.all('SELECT id FROM products')) catalog.refreshRating(r.id);
  });
  catalog.invalidateCategories();
  return summary;
}

module.exports = { hasDemoData, removeDemoData };
