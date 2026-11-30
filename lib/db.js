'use strict';
// Thin database layer. In production it is a mysql2 connection pool; tests plug in another driver.
let pool = null;

function connect() {
  if (pool) return pool;
  const mysql = require('mysql2/promise');
  pool = mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'hobbyhub',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'hobbyhub',
    waitForConnections: true,
    connectionLimit: 10,
    dateStrings: true, // DATE/DATETIME come back as plain strings
    charset: 'utf8mb4',
  });
  return pool;
}

const setPool = (custom) => { pool = custom; };
const p = () => pool || connect();

async function all(sql, params = []) { const [rows] = await p().execute(sql, params); return rows; }
async function one(sql, params = []) { const rows = await all(sql, params); return rows[0] || null; }
async function run(sql, params = []) { const [result] = await p().execute(sql, params); return result; }
async function runScript(sql) { // used by setup: several statements at once
  const statements = sql.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean);
  for (const statement of statements) await p().query(statement);
}
const close = async () => { if (pool && pool.end) await pool.end(); pool = null; };

module.exports = { all, one, run, runScript, setPool, close };
