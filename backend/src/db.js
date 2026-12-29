const { Pool, types } = require('pg');

// Keep DATE columns as "YYYY-MM-DD" strings so time zones cannot shift them.
types.setTypeParser(types.builtins.DATE, (value) => value);

function createPool(connectionString) {
  const pool = new Pool({ connectionString, max: 10 });
  pool.on('error', (err) => console.error(JSON.stringify({ level: 'error', msg: 'idle db client', code: err.code })));
  return pool;
}

async function inTransaction(pool, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { createPool, inTransaction };
