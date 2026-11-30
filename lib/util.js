'use strict';
const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (message) => new HttpError(400, message);

const pad = (n) => String(n).padStart(2, '0');
// "Today" is the server's local date (the TZ setting decides which).
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (dateStr, n) => { const [y, m, d] = dateStr.split('-').map(Number); return localDate(new Date(y, m - 1, d + n)); };
function isRealDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}
// Weeks start on Monday.
const mondayOf = (dateStr) => { const [y, m, d] = dateStr.split('-').map(Number); return addDays(dateStr, -((new Date(y, m - 1, d).getDay() + 6) % 7)); };

const sqlNow = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString().slice(0, 19).replace('T', ' ');

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}
async function verifyPassword(password, stored) {
  const [scheme, saltHex, keyHex] = String(stored).split('$');
  if (scheme !== 'scrypt' || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('hex');

function text(value, label, min, max) {
  const v = typeof value === 'string' ? value.trim() : '';
  if (v.length < min) throw bad(min === 1 ? `${label} is required.` : `${label} must be at least ${min} characters.`);
  if (v.length > max) throw bad(`${label} can be up to ${max} characters.`);
  return v;
}
const optionalText = (value, label, max) => (value ? text(value, label, 0, max) : '');

function whole(value, label, min, max) {
  const ok = (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value.trim()))) && Number.isInteger(Number(value));
  const n = Number(value);
  if (!ok || n < min || n > max) throw bad(`${label} must be a whole number from ${min} to ${max}.`);
  return n;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseCookies(header = '') {
  const jar = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) jar[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return jar;
}

function readJson(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) { reject(new HttpError(413, 'That request is too large.')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        return resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch (_e) { return reject(bad('Invalid request.')); }
    });
    req.on('error', reject);
  });
}

module.exports = { HttpError, bad, localDate, addDays, isRealDate, mondayOf, sqlNow, hashPassword, verifyPassword, sha256, newToken, text, optionalText, whole, EMAIL, parseCookies, readJson };
