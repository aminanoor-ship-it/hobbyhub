'use strict';
const db = require('./db');
const u = require('./util');

const { HttpError, bad } = u;
const SESSION_MS = 7 * 24 * 3600 * 1000;
const COOKIE = 'hb_sid';
const STATUSES = ['active', 'paused', 'wishlist', 'done'];

// ---------------------------------------------------------------- sessions
function setCookie(ctx, token, maxAgeSeconds) {
  const h = ctx.req.headers;
  const secure = (h['cloudfront-forwarded-proto'] === 'https' || h['x-forwarded-proto'] === 'https') ? '; Secure' : '';
  ctx.res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}${secure}`);
}

async function startSession(ctx, userId) {
  const token = u.newToken();
  await db.run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', [u.sha256(token), userId, u.sqlNow(SESSION_MS)]);
  setCookie(ctx, token, SESSION_MS / 1000);
}

async function currentUser(req) {
  const token = u.parseCookies(req.headers.cookie)[COOKIE];
  if (!token) return null;
  return db.one(
    'SELECT u.id, u.full_name, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.blocked = 0',
    [u.sha256(token), u.sqlNow()],
  );
}

const publicUser = (user) => ({ id: user.id, full_name: user.full_name, email: user.email, role: user.role });

// Slow down password guessing: 8 failed logins per 10 minutes per address.
const failures = new Map();
function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  return (local && forwarded ? forwarded.split(',')[0].trim() : req.socket.remoteAddress) || 'unknown';
}
function tooManyFailures(ip) {
  const entry = failures.get(ip);
  if (entry && entry.resetAt < Date.now()) failures.delete(ip);
  return (failures.get(ip)?.count || 0) >= 8;
}
function recordFailure(ip) {
  const entry = failures.get(ip) || { count: 0, resetAt: Date.now() + 600000 };
  entry.count += 1;
  failures.set(ip, entry);
}

// ---------------------------------------------------------------- helpers
const routes = [];
const add = (method, path, options, handler) => {
  const names = [];
  const pattern = new RegExp(`^${path.replace(/:([a-z]+)/g, (_m, n) => { names.push(n); return '([^/]+)'; })}$`);
  routes.push({ method, pattern, names, options, handler });
};
const PUBLIC = {};
const AUTH = { auth: true };
const MEMBER = { auth: true, member: true }; // a normal user (admins do not keep hobbies)
const ADMIN = { auth: true, admin: true };

const id = (value, label = 'item') => {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw bad(`Invalid ${label}.`);
  return n;
};

const num = (v) => Number(v || 0);

const HOBBY_SELECT = `SELECT h.id, h.name, h.description, h.status, h.weekly_goal, h.category_id, h.created_at, c.name AS category,
    (SELECT COALESCE(SUM(a.minutes), 0) FROM activities a WHERE a.hobby_id = h.id) AS total_minutes,
    (SELECT COALESCE(SUM(a.minutes), 0) FROM activities a WHERE a.hobby_id = h.id AND a.activity_date >= ?) AS week_minutes,
    (SELECT COUNT(*) FROM activities a WHERE a.hobby_id = h.id) AS sessions,
    (SELECT MAX(a.activity_date) FROM activities a WHERE a.hobby_id = h.id) AS last_date
  FROM hobbies h JOIN categories c ON c.id = h.category_id`;

const hobbyOut = (h) => ({
  id: h.id, name: h.name, description: h.description, status: h.status, weekly_goal: num(h.weekly_goal),
  category_id: h.category_id, category: h.category, created_at: h.created_at,
  total_minutes: num(h.total_minutes), week_minutes: num(h.week_minutes), sessions: num(h.sessions), last_date: h.last_date || null,
});

async function hobbyInput(body) {
  const name = u.text(body.name, 'Name', 2, 100);
  const description = u.optionalText(body.description, 'Description', 500);
  const status = STATUSES.includes(body.status) ? body.status : 'active';
  const weeklyGoal = body.weekly_goal === undefined || body.weekly_goal === '' || body.weekly_goal === null ? 0 : u.whole(body.weekly_goal, 'Weekly goal', 0, 10080);
  const category = await db.one('SELECT id FROM categories WHERE id = ? AND active = 1', [id(body.category_id, 'category')]);
  if (!category) throw bad('Choose a category from the list.');
  return { name, description, status, weeklyGoal, categoryId: category.id };
}

async function ownHobby(userId, hobbyId) {
  const hobby = await db.one('SELECT id FROM hobbies WHERE id = ? AND user_id = ?', [id(hobbyId, 'hobby'), userId]);
  if (!hobby) throw new HttpError(404, 'Hobby not found.');
  return hobby;
}

// ---------------------------------------------------------------- accounts
add('POST', '/api/register', PUBLIC, async (ctx) => {
  const { body } = ctx;
  const fullName = u.text(body.full_name, 'Full name', 2, 100);
  const email = u.text(body.email, 'Email', 3, 190).toLowerCase();
  if (!u.EMAIL.test(email)) throw bad('Enter a valid email address.');
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 8 || password.length > 128) throw bad('Password must be 8–128 characters.');
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) throw bad('Password needs letters and numbers.');
  if (await db.one('SELECT id FROM users WHERE email = ?', [email])) throw new HttpError(409, 'That email is already registered.');
  const result = await db.run(
    'INSERT INTO users (full_name, email, password_hash, role, blocked, created_at) VALUES (?, ?, ?, ?, 0, ?)',
    [fullName, email, await u.hashPassword(password), 'user', u.sqlNow()],
  );
  await startSession(ctx, result.insertId);
  ctx.status = 201;
  return { user: { id: result.insertId, full_name: fullName, email, role: 'user' } };
});

add('POST', '/api/login', PUBLIC, async (ctx) => {
  const ip = clientIp(ctx.req);
  if (tooManyFailures(ip)) throw new HttpError(429, 'Too many attempts. Please wait a few minutes and try again.');
  const email = typeof ctx.body.email === 'string' ? ctx.body.email.trim().toLowerCase() : '';
  const password = typeof ctx.body.password === 'string' ? ctx.body.password : '';
  const found = email ? await db.one('SELECT * FROM users WHERE email = ?', [email]) : null;
  const ok = found ? await u.verifyPassword(password, found.password_hash) : false;
  if (!ok) { recordFailure(ip); throw new HttpError(401, 'Incorrect email or password.'); }
  if (found.blocked) throw new HttpError(403, 'This account has been blocked. Please contact the administrator.');
  await startSession(ctx, found.id);
  return { user: publicUser(found) };
});

add('POST', '/api/logout', PUBLIC, async (ctx) => {
  const token = u.parseCookies(ctx.req.headers.cookie)[COOKIE];
  if (token) await db.run('DELETE FROM sessions WHERE token_hash = ?', [u.sha256(token)]);
  setCookie(ctx, '', 0);
  return { message: 'Signed out.' };
});

add('GET', '/api/me', PUBLIC, async ({ user }) => ({ user: user ? publicUser(user) : null }));

// ---------------------------------------------------------------- categories
add('GET', '/api/categories', AUTH, async () => ({ categories: await db.all('SELECT id, name FROM categories WHERE active = 1 ORDER BY name') }));

// ---------------------------------------------------------------- hobbies
add('GET', '/api/hobbies', MEMBER, async ({ user }) => {
  const rows = await db.all(`${HOBBY_SELECT} WHERE h.user_id = ? ORDER BY h.name`, [u.mondayOf(u.localDate()), user.id]);
  return { hobbies: rows.map(hobbyOut) };
});

add('POST', '/api/hobbies', MEMBER, async (ctx) => {
  const h = await hobbyInput(ctx.body);
  const count = await db.one('SELECT COUNT(*) AS c FROM hobbies WHERE user_id = ?', [ctx.user.id]);
  if (num(count.c) >= 200) throw bad('You have reached the limit of 200 hobbies.');
  const result = await db.run(
    'INSERT INTO hobbies (user_id, category_id, name, description, status, weekly_goal, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [ctx.user.id, h.categoryId, h.name, h.description, h.status, h.weeklyGoal, u.sqlNow()],
  );
  ctx.status = 201;
  return { id: result.insertId };
});

add('GET', '/api/hobbies/:id', MEMBER, async ({ params, user }) => {
  const row = await db.one(`${HOBBY_SELECT} WHERE h.id = ? AND h.user_id = ?`, [u.mondayOf(u.localDate()), id(params.id, 'hobby'), user.id]);
  if (!row) throw new HttpError(404, 'Hobby not found.');
  const activities = await db.all(
    'SELECT id, activity_date AS date, minutes, notes FROM activities WHERE hobby_id = ? ORDER BY activity_date DESC, id DESC LIMIT 100',
    [row.id],
  );
  return { hobby: hobbyOut(row), activities };
});

add('PUT', '/api/hobbies/:id', MEMBER, async ({ params, body, user }) => {
  const hobby = await ownHobby(user.id, params.id);
  const h = await hobbyInput(body);
  await db.run('UPDATE hobbies SET category_id = ?, name = ?, description = ?, status = ?, weekly_goal = ? WHERE id = ?', [h.categoryId, h.name, h.description, h.status, h.weeklyGoal, hobby.id]);
  return { message: 'Hobby saved.' };
});

add('DELETE', '/api/hobbies/:id', MEMBER, async ({ params, user }) => {
  const hobby = await ownHobby(user.id, params.id);
  await db.run('DELETE FROM activities WHERE hobby_id = ?', [hobby.id]);
  await db.run('DELETE FROM hobbies WHERE id = ?', [hobby.id]);
  return { message: 'Hobby deleted.' };
});

// ---------------------------------------------------------------- activity log
add('POST', '/api/hobbies/:id/activities', MEMBER, async (ctx) => {
  const hobby = await ownHobby(ctx.user.id, ctx.params.id);
  const { body } = ctx;
  const date = typeof body.date === 'string' ? body.date : '';
  if (!u.isRealDate(date)) throw bad('Choose a valid date.');
  const today = u.localDate();
  if (date > today) throw bad('You cannot log an activity in the future.');
  if (date < u.addDays(today, -1825)) throw bad('That date is too far in the past.');
  const minutes = u.whole(body.minutes, 'Minutes', 1, 1440);
  const notes = u.optionalText(body.notes, 'Notes', 500);
  const result = await db.run('INSERT INTO activities (hobby_id, user_id, activity_date, minutes, notes, created_at) VALUES (?, ?, ?, ?, ?, ?)', [hobby.id, ctx.user.id, date, minutes, notes, u.sqlNow()]);
  ctx.status = 201;
  return { id: result.insertId };
});

add('DELETE', '/api/activities/:id', MEMBER, async ({ params, user }) => {
  const result = await db.run('DELETE FROM activities WHERE id = ? AND user_id = ?', [id(params.id, 'activity'), user.id]);
  if (!result.affectedRows) throw new HttpError(404, 'Entry not found.');
  return { message: 'Entry deleted.' };
});

// ---------------------------------------------------------------- dashboard
add('GET', '/api/dashboard', MEMBER, async ({ user }) => {
  const today = u.localDate();
  const weekStart = u.mondayOf(today);
  const hobbies = (await db.all(`${HOBBY_SELECT} WHERE h.user_id = ?`, [weekStart, user.id])).map(hobbyOut);
  const rows = await db.all('SELECT hobby_id, activity_date AS d, minutes FROM activities WHERE user_id = ? AND activity_date >= ?', [user.id, u.addDays(today, -364)]);

  const byDay = new Map();
  for (const r of rows) byDay.set(r.d, (byDay.get(r.d) || 0) + num(r.minutes));
  const last7 = [];
  for (let i = 6; i >= 0; i -= 1) { const d = u.addDays(today, -i); last7.push({ date: d, minutes: byDay.get(d) || 0 }); }

  const since30 = u.addDays(today, -29);
  let week = 0; let month = 0;
  const perHobby = new Map();
  for (const r of rows) {
    if (r.d >= weekStart) week += num(r.minutes);
    if (r.d >= since30) { month += num(r.minutes); perHobby.set(r.hobby_id, (perHobby.get(r.hobby_id) || 0) + num(r.minutes)); }
  }
  // Streak: consecutive days with at least one entry, counting back from today (or yesterday if nothing yet today).
  let cursor = byDay.get(today) ? today : u.addDays(today, -1);
  let streak = 0;
  while (byDay.get(cursor)) { streak += 1; cursor = u.addDays(cursor, -1); }

  const names = new Map(hobbies.map((h) => [h.id, h.name]));
  const top = [...perHobby.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).filter(([hid]) => names.has(hid)).map(([hid, minutes]) => ({ id: hid, name: names.get(hid), minutes }));
  const goals = hobbies.filter((h) => h.status === 'active' && h.weekly_goal > 0).map((h) => ({ id: h.id, name: h.name, goal: h.weekly_goal, minutes: h.week_minutes }));
  const recent = await db.all(
    `SELECT a.id, a.hobby_id, a.activity_date AS date, a.minutes, a.notes, h.name AS hobby
       FROM activities a JOIN hobbies h ON h.id = a.hobby_id WHERE a.user_id = ? ORDER BY a.activity_date DESC, a.id DESC LIMIT 8`,
    [user.id],
  );
  const counts = { active: 0, paused: 0, wishlist: 0, done: 0 };
  for (const h of hobbies) counts[h.status] += 1;
  return { today, counts, hobbies: hobbies.length, week_minutes: week, month_minutes: month, streak, last7, top, goals, recent };
});

// ---------------------------------------------------------------- admin
add('GET', '/api/admin/stats', ADMIN, async () => {
  const count = async (sql) => num((await db.one(sql)).c);
  return {
    users: await count("SELECT COUNT(*) AS c FROM users WHERE role = 'user'"),
    blocked: await count("SELECT COUNT(*) AS c FROM users WHERE role = 'user' AND blocked = 1"),
    hobbies: await count('SELECT COUNT(*) AS c FROM hobbies'),
    activities: await count('SELECT COUNT(*) AS c FROM activities'),
    minutes: await count('SELECT COALESCE(SUM(minutes), 0) AS c FROM activities'),
    categories: await count('SELECT COUNT(*) AS c FROM categories WHERE active = 1'),
  };
});

add('GET', '/api/admin/users', ADMIN, async () => ({
  users: await db.all(
    `SELECT u.id, u.full_name, u.email, u.role, u.blocked, u.created_at,
            (SELECT COUNT(*) FROM hobbies h WHERE h.user_id = u.id) AS hobby_count
       FROM users u ORDER BY u.created_at DESC, u.id DESC LIMIT 500`,
  ),
}));

add('POST', '/api/admin/users/:id/block', ADMIN, async ({ params, body, user }) => {
  const target = await db.one('SELECT id, role FROM users WHERE id = ?', [id(params.id, 'user')]);
  if (!target) throw new HttpError(404, 'User not found.');
  if (target.role === 'admin' || target.id === user.id) throw bad('Administrator accounts cannot be blocked.');
  const blocked = body.blocked ? 1 : 0;
  await db.run('UPDATE users SET blocked = ? WHERE id = ?', [blocked, target.id]);
  if (blocked) await db.run('DELETE FROM sessions WHERE user_id = ?', [target.id]);
  return { message: blocked ? 'User blocked.' : 'User unblocked.' };
});

add('GET', '/api/admin/categories', ADMIN, async () => ({
  categories: await db.all('SELECT c.id, c.name, c.active, (SELECT COUNT(*) FROM hobbies h WHERE h.category_id = c.id) AS hobby_count FROM categories c ORDER BY c.name'),
}));

async function categoryName(value) {
  return u.text(value, 'Category name', 2, 60);
}

add('POST', '/api/admin/categories', ADMIN, async (ctx) => {
  const name = await categoryName(ctx.body.name);
  try {
    const result = await db.run('INSERT INTO categories (name, active) VALUES (?, 1)', [name]);
    ctx.status = 201;
    return { id: result.insertId };
  } catch (error) {
    if (error && error.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'That category already exists.');
    throw error;
  }
});

add('PUT', '/api/admin/categories/:id', ADMIN, async ({ params, body }) => {
  const name = await categoryName(body.name);
  try {
    const result = await db.run('UPDATE categories SET name = ? WHERE id = ?', [name, id(params.id, 'category')]);
    if (!result.affectedRows) throw new HttpError(404, 'Category not found.');
    return { message: 'Category renamed.' };
  } catch (error) {
    if (error && error.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'That category already exists.');
    throw error;
  }
});

add('POST', '/api/admin/categories/:id/active', ADMIN, async ({ params, body }) => {
  // Categories are hidden, not erased, so existing hobbies keep theirs.
  const result = await db.run('UPDATE categories SET active = ? WHERE id = ?', [body.active ? 1 : 0, id(params.id, 'category')]);
  if (!result.affectedRows) throw new HttpError(404, 'Category not found.');
  return { message: body.active ? 'Category is available again.' : 'Category hidden from new hobbies.' };
});

// ---------------------------------------------------------------- dispatcher
async function handleApi(req, res, pathname, query) {
  const method = req.method;
  // Only our own pages may change data: browsers cannot add this header from another site.
  if (method !== 'GET' && method !== 'HEAD' && req.headers['x-requested-with'] !== 'fetch') throw new HttpError(403, 'Request blocked.');
  for (const route of routes) {
    if (route.method !== method) continue;
    const match = route.pattern.exec(pathname);
    if (!match) continue;
    const params = {};
    route.names.forEach((name, i) => { params[name] = decodeURIComponent(match[i + 1]); });
    const user = await currentUser(req);
    if (route.options.auth && !user) throw new HttpError(401, 'Please sign in to continue.');
    if (route.options.admin && user.role !== 'admin') throw new HttpError(403, 'Administrator access is required.');
    if (route.options.member && user.role !== 'user') throw new HttpError(403, 'Administrators manage the site but do not keep hobbies.');
    const body = method === 'GET' || method === 'HEAD' ? {} : await u.readJson(req);
    const ctx = { req, res, params, query, body, user, status: 200 };
    const data = await route.handler(ctx);
    return { status: ctx.status, data };
  }
  throw new HttpError(404, 'Not found.');
}

module.exports = { handleApi };
