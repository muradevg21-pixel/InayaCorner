'use strict';
const fs = require('fs');
const path = require('path');
const db = require('./index');

/** Applies the (idempotent) schema. Future structural changes go below, guarded by PRAGMA user_version. */
function migrate() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  db.exec(sql);
  const version = db.value('PRAGMA user_version');
  if (version < 1) {
    db.exec('PRAGMA user_version = 1');
  }
}

module.exports = migrate;
