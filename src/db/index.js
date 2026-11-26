'use strict';
/**
 * Thin synchronous wrapper around Node's built-in SQLite (node:sqlite).
 * - All queries use bound parameters (never string-concatenated user input).
 * - Prepared statements are cached.
 * - db.tx(fn) runs fn inside a transaction (nested calls join the outer one).
 */
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../config');

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
const raw = new DatabaseSync(config.dbPath);
raw.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA synchronous = NORMAL;
`);

const cache = new Map();
function stmt(sql) {
  let s = cache.get(sql);
  if (!s) {
    s = raw.prepare(sql);
    cache.set(sql, s);
  }
  return s;
}

function norm(params) {
  return params.map((v) => {
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (v instanceof Date) return v.toISOString().replace('T', ' ').slice(0, 19);
    return v;
  });
}

let depth = 0;

const db = {
  raw,
  get(sql, ...params) {
    return stmt(sql).get(...norm(params));
  },
  all(sql, ...params) {
    return stmt(sql).all(...norm(params));
  },
  run(sql, ...params) {
    const r = stmt(sql).run(...norm(params));
    return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
  },
  exec(sql) {
    raw.exec(sql);
  },
  /** Value of the first column of the first row (or fallback). */
  value(sql, ...params) {
    const row = stmt(sql).get(...norm(params));
    if (!row) return undefined;
    const k = Object.keys(row)[0];
    return row[k];
  },
  tx(fn) {
    if (depth > 0) return fn();
    raw.exec('BEGIN IMMEDIATE');
    depth++;
    try {
      const result = fn();
      depth--;
      raw.exec('COMMIT');
      return result;
    } catch (err) {
      depth--;
      try { raw.exec('ROLLBACK'); } catch (_) { /* already rolled back */ }
      throw err;
    }
  },
  close() {
    raw.close();
  },
};

module.exports = db;
