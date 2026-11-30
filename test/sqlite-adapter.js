'use strict';
// Test-only stand-in for a MySQL pool, backed by Node's built-in SQLite.
// It lets the tests run without a MySQL server; production always uses mysql2.
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, full_name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', blocked INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at TEXT NOT NULL);
CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE hobbies (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, category_id INTEGER NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active', weekly_goal INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE activities (id INTEGER PRIMARY KEY AUTOINCREMENT, hobby_id INTEGER NOT NULL, user_id INTEGER NOT NULL, activity_date TEXT NOT NULL, minutes INTEGER NOT NULL, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
`;

function createPool() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(SCHEMA);
  const toMysqlError = (error) => {
    if (/UNIQUE constraint/i.test(error.message)) { const e = new Error(error.message); e.code = 'ER_DUP_ENTRY'; return e; }
    return error;
  };
  return {
    async execute(sql, params = []) {
      try {
        const stmt = sqlite.prepare(sql);
        if (/^\s*select/i.test(sql)) return [stmt.all(...params).map((r) => ({ ...r }))];
        const r = stmt.run(...params);
        return [{ insertId: Number(r.lastInsertRowid), affectedRows: Number(r.changes) }];
      } catch (error) { throw toMysqlError(error); }
    },
    async query(sql) { sqlite.exec(sql); return [[]]; },
  };
}

module.exports = { createPool };
