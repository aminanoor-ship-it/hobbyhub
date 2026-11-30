'use strict';
const assert = require('assert');
const db = require('../lib/db');
const { createPool } = require('./sqlite-adapter');
const { seed } = require('../lib/seed');
const u = require('../lib/util');
const { createServer } = require('../server');

let passed = 0;
const check = (name, condition) => { assert.ok(condition, name); passed += 1; console.log('  ok -', name); };

(async () => {
  db.setPool(createPool());
  const made = await seed({ adminEmail: 'admin@test.example', adminPassword: 'AdminPass1' });
  assert.ok(made.admin);
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const client = () => {
    let cookie = '';
    return async (method, path, body) => {
      const res = await fetch(base + path, {
        method, redirect: 'manual',
        headers: { 'Content-Type': 'application/json', ...(method !== 'GET' ? { 'X-Requested-With': 'fetch' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const text = await res.text();
      let data = null; try { data = JSON.parse(text); } catch (_e) { data = text; }
      return { status: res.status, data, headers: res.headers };
    };
  };
  const anon = client(); const ann = client(); const ben = client(); const admin = client();
  const today = u.localDate();
  const day = (n) => u.addDays(today, n);

  console.log('Pages and access');
  let r = await anon('GET', '/');
  check('home page is served', r.status === 200 && String(r.data).includes('HobbyHub'));
  r = await anon('GET', '/..%2f..%2fpackage.json');
  check('path traversal is blocked', r.status === 404);
  r = await anon('GET', '/.env');
  check('dotfiles are blocked', r.status === 404);
  r = await anon('GET', '/api/hobbies');
  check('hobbies need login (401)', r.status === 401);
  r = await anon('GET', '/api/dashboard');
  check('dashboard needs login (401)', r.status === 401);

  console.log('Accounts');
  r = await anon('POST', '/api/register', { full_name: 'X', email: 'bad', password: '1' });
  check('registration validates input', r.status === 400);
  r = await ann('POST', '/api/register', { full_name: 'Amina Noor', email: 'Amina@Example.com', password: 'Secret123' });
  check('user can register', r.status === 201 && r.data.user.role === 'user' && r.data.user.email === 'amina@example.com');
  r = await ben('POST', '/api/register', { full_name: 'Ben Otieno', email: 'ben@example.com', password: 'Secret123' });
  check('second user registers', r.status === 201);
  r = await anon('POST', '/api/register', { full_name: 'Again', email: 'amina@example.com', password: 'Secret123' });
  check('duplicate email is rejected (409)', r.status === 409);
  r = await anon('POST', '/api/login', { email: 'amina@example.com', password: 'wrong' });
  check('wrong password is rejected (401)', r.status === 401);
  r = await fetch(`${base}/api/logout`, { method: 'POST' });
  check('requests without the safety header are blocked (403)', r.status === 403);

  console.log('Categories and hobbies');
  r = await ann('GET', '/api/categories');
  check('9 sample categories', r.data.categories.length === 9);
  const cat = r.data.categories[0].id;
  const cat2 = r.data.categories[2].id;
  r = await ann('POST', '/api/hobbies', { name: 'x', category_id: cat });
  check('hobby name is validated (400)', r.status === 400);
  r = await ann('POST', '/api/hobbies', { name: 'Football', category_id: 999 });
  check('unknown category is rejected (400)', r.status === 400);
  r = await ann('POST', '/api/hobbies', { name: 'Football', category_id: cat, weekly_goal: -5 });
  check('negative goal is rejected (400)', r.status === 400);
  r = await ann('POST', '/api/hobbies', { name: 'Football', category_id: cat, description: 'Saturdays at the park', weekly_goal: 180 });
  check('user adds a hobby', r.status === 201);
  const football = r.data.id;
  r = await ann('POST', '/api/hobbies', { name: 'Guitar', category_id: cat2, weekly_goal: 60, status: 'active' });
  const guitar = r.data.id;
  r = await ann('POST', '/api/hobbies', { name: 'Pottery', category_id: cat, status: 'wishlist' });
  check('wishlist hobby is accepted', r.status === 201);
  r = await ben('POST', '/api/hobbies', { name: 'Chess', category_id: cat });
  const chess = r.data.id;
  r = await ann('GET', '/api/hobbies');
  check('user sees only own hobbies', r.data.hobbies.length === 3 && !r.data.hobbies.some((h) => h.name === 'Chess'));
  check('new hobby starts at zero minutes', r.data.hobbies.every((h) => h.total_minutes === 0 && h.last_date === null));

  console.log('Logging activities');
  r = await ann('POST', `/api/hobbies/${football}/activities`, { date: today, minutes: 0 });
  check('zero minutes is rejected (400)', r.status === 400);
  r = await ann('POST', `/api/hobbies/${football}/activities`, { date: today, minutes: 5000 });
  check('more than 24 hours is rejected (400)', r.status === 400);
  r = await ann('POST', `/api/hobbies/${football}/activities`, { date: day(1), minutes: 30 });
  check('future date is rejected (400)', r.status === 400);
  r = await ann('POST', `/api/hobbies/${football}/activities`, { date: '2026-02-30', minutes: 30 });
  check('impossible date is rejected (400)', r.status === 400);
  r = await ann('POST', `/api/hobbies/${football}/activities`, { date: day(-4000), minutes: 30 });
  check('very old date is rejected (400)', r.status === 400);
  r = await ben('POST', `/api/hobbies/${football}/activities`, { date: today, minutes: 30 });
  check("cannot log on someone else's hobby (404)", r.status === 404);
  // Football: today 60, yesterday 45, 2 days ago 30 -> streak 3. Guitar: today 20.
  for (const [d, m, notes] of [[today, 60, 'Scored twice'], [day(-1), 45, ''], [day(-2), 30, 'Training']]) {
    r = await ann('POST', `/api/hobbies/${football}/activities`, { date: d, minutes: m, notes });
    check(`logged ${m} minutes on ${d}`, r.status === 201);
  }
  r = await ann('POST', `/api/hobbies/${guitar}/activities`, { date: today, minutes: 20 });
  const guitarLog = r.data.id;
  r = await ann('POST', `/api/hobbies/${football}/activities`, { date: day(-40), minutes: 100 });

  console.log('Hobby details and dashboard');
  r = await ann('GET', `/api/hobbies/${football}`);
  check('hobby page lists entries newest first', r.data.activities.length === 4 && r.data.activities[0].date === today);
  check('hobby totals are right (235 min, 4 sessions)', r.data.hobby.total_minutes === 235 && r.data.hobby.sessions === 4);
  r = await ben('GET', `/api/hobbies/${football}`);
  check("other users cannot open someone's hobby (404)", r.status === 404);
  r = await ann('GET', '/api/dashboard');
  const d = r.data;
  const monday = u.mondayOf(today);
  const expectedWeek = [[today, 80], [day(-1), 45], [day(-2), 30]].filter(([dt]) => dt >= monday).reduce((a, [, m]) => a + m, 0);
  check('dashboard counts hobbies by status', d.hobbies === 3 && d.counts.active === 2 && d.counts.wishlist === 1);
  check('this-week minutes are right', d.week_minutes === expectedWeek);
  check('last-30-days minutes exclude old entries (155)', d.month_minutes === 155);
  check('streak counts consecutive days (3)', d.streak === 3);
  check('last 7 days chart has 7 entries ending today (80)', d.last7.length === 7 && d.last7[6].date === today && d.last7[6].minutes === 80);
  check('top hobbies are ordered', d.top[0].name === 'Football' && d.top[0].minutes === 135);
  check('weekly goals show progress', d.goals.length === 2 && d.goals.find((g) => g.name === 'Guitar').minutes === 20);
  check('recent activity lists newest first', d.recent.length === 5 && d.recent[0].date === today);
  r = await ben('GET', '/api/dashboard');
  check('another user has an empty dashboard', r.data.hobbies === 1 && r.data.streak === 0 && r.data.week_minutes === 0);

  console.log('Editing and deleting');
  r = await ann('PUT', `/api/hobbies/${guitar}`, { name: 'Acoustic guitar', category_id: cat2, status: 'paused', weekly_goal: 90, description: 'Learning chords' });
  check('user edits a hobby', r.status === 200);
  r = await ann('GET', `/api/hobbies/${guitar}`);
  check('edit is saved', r.data.hobby.name === 'Acoustic guitar' && r.data.hobby.status === 'paused' && r.data.hobby.weekly_goal === 90);
  r = await ann('GET', '/api/dashboard');
  check('paused hobbies drop out of weekly goals', r.data.goals.length === 1);
  r = await ben('PUT', `/api/hobbies/${guitar}`, { name: 'Hacked', category_id: cat });
  check("cannot edit someone else's hobby (404)", r.status === 404);
  r = await ben('DELETE', `/api/hobbies/${guitar}`);
  check("cannot delete someone else's hobby (404)", r.status === 404);
  r = await ben('DELETE', `/api/activities/${guitarLog}`);
  check("cannot delete someone else's entry (404)", r.status === 404);
  r = await ann('DELETE', `/api/activities/${guitarLog}`);
  check('user deletes an entry', r.status === 200);
  r = await ann('DELETE', `/api/hobbies/${football}`);
  check('user deletes a hobby with its entries', r.status === 200);
  const left = await db.one('SELECT COUNT(*) AS c FROM activities WHERE hobby_id = ?', [football]);
  check('its entries are gone too', Number(left.c) === 0);
  r = await ann('GET', '/api/hobbies');
  check('2 hobbies remain', r.data.hobbies.length === 2);

  console.log('Admin');
  r = await admin('POST', '/api/login', { email: 'admin@test.example', password: 'AdminPass1' });
  check('admin logs in', r.status === 200 && r.data.user.role === 'admin');
  r = await ann('GET', '/api/admin/stats');
  check('normal users cannot open admin data (403)', r.status === 403);
  r = await admin('GET', '/api/hobbies');
  check('admin does not keep hobbies (403)', r.status === 403);
  r = await admin('GET', '/api/admin/stats');
  check('stats: 2 users, 3 hobbies, 9 categories', r.data.users === 2 && r.data.hobbies === 3 && r.data.categories === 9);
  r = await admin('POST', '/api/admin/categories', { name: 'Photography' });
  check('admin adds a category', r.status === 201);
  const photo = r.data.id;
  r = await admin('POST', '/api/admin/categories', { name: 'Photography' });
  check('duplicate category is rejected (409)', r.status === 409);
  r = await admin('PUT', `/api/admin/categories/${photo}`, { name: 'Photography & Video' });
  check('admin renames a category', r.status === 200);
  r = await ann('POST', '/api/hobbies', { name: 'Street photos', category_id: photo });
  check('users can use the new category', r.status === 201);
  r = await admin('POST', `/api/admin/categories/${photo}/active`, { active: false });
  r = await ann('POST', '/api/hobbies', { name: 'More photos', category_id: photo });
  check('hidden category cannot be chosen (400)', r.status === 400);
  r = await ann('GET', '/api/categories');
  check('hidden category leaves the list', !r.data.categories.some((c) => c.id === photo));
  r = await admin('GET', '/api/admin/categories');
  check('admin sees all categories with usage', r.data.categories.length === 10 && r.data.categories.find((c) => c.id === photo).hobby_count === 1);

  r = await admin('GET', '/api/admin/users');
  const benUser = r.data.users.find((x) => x.email === 'ben@example.com');
  check('admin lists users with hobby counts', r.data.users.length === 3 && benUser.hobby_count === 1);
  r = await admin('POST', `/api/admin/users/${benUser.id}/block`, { blocked: true });
  check('admin blocks a user', r.status === 200);
  r = await ben('GET', '/api/me');
  check('blocked user is signed out at once', r.data.user === null);
  r = await ben('POST', '/api/login', { email: 'ben@example.com', password: 'Secret123' });
  check('blocked user cannot log in (403)', r.status === 403);
  await admin('POST', `/api/admin/users/${benUser.id}/block`, { blocked: false });
  r = await ben('POST', '/api/login', { email: 'ben@example.com', password: 'Secret123' });
  check('unblocked user can log in again', r.status === 200);
  const adminId = (await admin('GET', '/api/me')).data.user.id;
  r = await admin('POST', `/api/admin/users/${adminId}/block`, { blocked: true });
  check('admins cannot be blocked (400)', r.status === 400);

  console.log('Security');
  await ann('POST', '/api/logout');
  r = await ann('GET', '/api/me');
  check('logging out ends the session', r.data.user === null);
  let last;
  for (let i = 0; i < 9; i += 1) last = await anon('POST', '/api/login', { email: 'nobody@example.com', password: 'nope' });
  check('repeated bad logins are rate limited (429)', last.status === 429);
  r = await anon('GET', '/');
  check('security headers are set', r.headers.get('x-frame-options') === 'DENY' && /default-src 'self'/.test(r.headers.get('content-security-policy')));

  server.close();
  await db.close();
  console.log(`\nAll ${passed} checks passed.`);
})().catch((error) => { console.error('\nTEST FAILED:', error.message); process.exit(1); });
