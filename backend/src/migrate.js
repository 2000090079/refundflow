const fs = require('node:fs');
const path = require('node:path');
const { inTransaction } = require('./db');
const rules = require('./policy/rules.json');

const MIGRATIONS = path.join(__dirname, '../db/migrations');

// Applies new SQL files once each, then syncs the policy rules from rules.json.
async function migrate(pool) {
  await inTransaction(pool, async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(727001)');
    await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
    const { rows } = await db.query('SELECT name FROM schema_migrations');
    const done = new Set(rows.map((r) => r.name));
    for (const name of fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
      if (done.has(name)) continue;
      await db.query(fs.readFileSync(path.join(MIGRATIONS, name), 'utf8'));
      await db.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    }
    await db.query('DELETE FROM policy_rules');
    for (const [index, r] of rules.entries()) {
      await db.query(
        'INSERT INTO policy_rules (id, priority, text, conditions, outcome, approver) VALUES ($1, $2, $3, $4, $5, $6)',
        [r.id, index + 1, r.text, r.conditions, r.outcome, r.approver ?? null],
      );
    }
  });
}

module.exports = { migrate };
