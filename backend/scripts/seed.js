// Adds the fictional orders and demo staff accounts. With --reset it first
// deletes ALL data, which also brings the relative order dates up to date.
const { loadConfig } = require('../src/config');
const { createPool, inTransaction } = require('../src/db');
const { migrate } = require('../src/migrate');
const { seed } = require('../src/seed');

const reset = process.argv.includes('--reset');

(async () => {
  const config = loadConfig();
  const { DEMO_AGENT_PASSWORD: agentPassword, DEMO_MANAGER_PASSWORD: managerPassword } = process.env;
  if (!(agentPassword?.length >= 12 && managerPassword?.length >= 12)) {
    throw new Error('Set DEMO_AGENT_PASSWORD and DEMO_MANAGER_PASSWORD (12 characters or more) in .env');
  }
  if (reset && process.env.ALLOW_DB_RESET !== 'true') {
    throw new Error('--reset deletes all data. Run it with ALLOW_DB_RESET=true if you mean it.');
  }
  const pool = createPool(config.DATABASE_URL);
  try {
    if (reset) await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    await migrate(pool);
    const count = await inTransaction(pool, (db) => seed(db, { agentPassword, managerPassword }));
    console.log(`Seeded ${count} fictional orders and 2 demo staff accounts`);
  } finally {
    await pool.end();
  }
})().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
