'use strict';
const crypto = require('crypto');
const db = require('./db');
const u = require('./util');

const CATEGORIES = ['Sports & Fitness', 'Arts & Crafts', 'Music', 'Reading & Writing', 'Cooking', 'Gaming', 'Outdoors', 'Learning', 'Other'];

async function seed({ adminEmail, adminPassword } = {}) {
  const made = {};
  if (!(await db.one('SELECT id FROM categories LIMIT 1'))) {
    for (const name of CATEGORIES) await db.run('INSERT INTO categories (name, active) VALUES (?, 1)', [name]);
    made.categories = CATEGORIES.length;
  }
  if (!(await db.one("SELECT id FROM users WHERE role = 'admin'"))) {
    const email = (adminEmail || 'admin@hobbyhub.example').toLowerCase();
    const password = adminPassword || `${crypto.randomBytes(6).toString('hex')}A1`;
    await db.run('INSERT INTO users (full_name, email, password_hash, role, blocked, created_at) VALUES (?, ?, ?, ?, 0, ?)', ['Site Admin', email, await u.hashPassword(password), 'admin', u.sqlNow()]);
    made.admin = { email, password };
  }
  return made;
}

module.exports = { seed };
