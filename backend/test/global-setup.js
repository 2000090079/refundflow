require('./env');
const { Client } = require('pg');
const { createPool } = require('../src/db');
const { migrate } = require('../src/migrate');
const { seed } = require('../src/seed');
const { passwords } = require('./helpers');

module.exports = async () => {
  const url = new URL(process.env.TEST_DATABASE_URL);
  const name = url.pathname.slice(1);
  if (!/^\w+_test$/.test(name)) throw new Error('TEST_DATABASE_URL must name a database ending in _test');

  const admin = new Client({ connectionString: Object.assign(new URL(url), { pathname: '/postgres' }).href });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();

  const pool = createPool(url.href);
  await migrate(pool);
  await migrate(pool); // must be safe to run again
  await seed(pool, { agentPassword: passwords.agent, managerPassword: passwords.manager });
  await pool.end();
};
