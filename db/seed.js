'use strict';
// Creates the tables, sample categories and the first admin account.
//   node db/seed.js            (uses DB_* settings from the environment)
const fs = require('fs');
const path = require('path');
const db = require('../lib/db');
const { seed } = require('../lib/seed');

(async () => {
  await db.runScript(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  const made = await seed({ adminEmail: process.env.ADMIN_EMAIL, adminPassword: process.env.ADMIN_PASSWORD });
  console.log('Database ready.');
  if (made.admin) {
    console.log('\n  Admin login (write this down now, it is shown only once):');
    console.log(`  Email:    ${made.admin.email}`);
    console.log(`  Password: ${made.admin.password}\n`);
  }
  await db.close();
})().catch((error) => { console.error('Setup failed:', error.message); process.exit(1); });
