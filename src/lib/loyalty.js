'use strict';
/** Loyalty / reward points ledger. Balance lives on users.loyalty_points; every change is recorded. */
const db = require('../db');

const REASONS = {
  signup: ['Welcome bonus', 'স্বাগতম বোনাস'],
  earned: ['Earned from order', 'অর্ডার থেকে অর্জিত'],
  redeemed: ['Used at checkout', 'চেকআউটে ব্যবহৃত'],
  refund: ['Returned (order cancelled)', 'ফেরত (অর্ডার বাতিল)'],
  adjust: ['Adjusted by admin', 'অ্যাডমিন সমন্বয়'],
};

function add(userId, points, reason, orderId = null, note = null) {
  points = Math.trunc(Number(points) || 0);
  if (!points) return;
  db.tx(() => {
    db.run('UPDATE users SET loyalty_points = MAX(0, loyalty_points + ?) WHERE id = ?', points, userId);
    db.run(
      'INSERT INTO loyalty_transactions (user_id, order_id, points, reason, note) VALUES (?, ?, ?, ?, ?)',
      userId, orderId, points, reason, note,
    );
  });
}

function history(userId, limit = 50) {
  return db.all(
    `SELECT lt.*, o.order_number FROM loyalty_transactions lt LEFT JOIN orders o ON o.id = lt.order_id
     WHERE lt.user_id = ? ORDER BY lt.id DESC LIMIT ?`,
    userId, limit,
  );
}

module.exports = { REASONS, add, history };
