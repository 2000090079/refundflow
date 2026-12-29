const { Client } = require('pg');
const { createPool } = require('../src/db');
const { migrate } = require('../src/migrate');
const { seed } = require('../src/seed');

// Drops and recreates a throwaway database, then adds the fictional orders.
// The name must end in _test or _eval, so it can never hit a real database.
async function createFreshDatabase(address, passwords) {
  const url = new URL(address);
  const name = url.pathname.slice(1);
  if (!/^\w+_(test|eval)$/.test(name)) throw new Error('The database name must end in _test or _eval');

  const admin = new Client({ connectionString: Object.assign(new URL(url), { pathname: '/postgres' }).href });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();

  const pool = createPool(url.href);
  await migrate(pool);
  await seed(pool, { agentPassword: passwords.agent, managerPassword: passwords.manager });
  return pool;
}

module.exports = { createFreshDatabase };
