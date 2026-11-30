'use strict';
// Starts the site on port 3100 with a throw-away in-memory database (no MySQL needed). For previews only.
const db = require('../lib/db');
const { createPool } = require('./sqlite-adapter');
const { seed } = require('../lib/seed');
const { createServer } = require('../server');
(async () => {
  db.setPool(createPool());
  await seed({ adminEmail: 'admin@hobbyhub.example', adminPassword: 'AdminPass1' });
  createServer().listen(3100, '127.0.0.1', () => console.log('preview on http://127.0.0.1:3100'));
})();
