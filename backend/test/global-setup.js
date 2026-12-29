require('./env');
const { createFreshDatabase } = require('../scripts/fresh-db');
const { migrate } = require('../src/migrate');
const { passwords } = require('./helpers');

module.exports = async () => {
  const pool = await createFreshDatabase(process.env.TEST_DATABASE_URL, passwords);
  await migrate(pool); // must be safe to run again
  await pool.end();
};
