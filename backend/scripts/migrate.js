const { loadConfig } = require('../src/config');
const { createPool } = require('../src/db');
const { migrate } = require('../src/migrate');

(async () => {
  const pool = createPool(loadConfig().DATABASE_URL);
  try {
    await migrate(pool);
    console.log('Database is up to date');
  } finally {
    await pool.end();
  }
})().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
