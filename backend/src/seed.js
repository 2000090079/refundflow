const { hashPassword } = require('./passwords');
const orders = require('../db/seed-orders.json');

const DAY = 86_400_000;

// Order dates are stored as "days ago" and turned into real dates here, so the
// refund windows still make sense whenever the demo is seeded.
async function seed(db, { agentPassword, managerPassword }, now = new Date()) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
  const daysAgo = (n) => (n == null ? null : new Date(Date.parse(today) - n * DAY).toISOString().slice(0, 10));

  for (const o of orders) {
    await db.query(
      `INSERT INTO orders (id, customer_name, customer_email, item_name, category, amount_inr, status, final_sale, ordered_at, delivered_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (id) DO NOTHING`,
      [o.id, o.customer, o.email, o.item, o.category, o.amountInr, o.status, o.finalSale ?? false,
        daysAgo(o.orderedDaysAgo), daysAgo(o.deliveredDaysAgo)],
    );
  }
  for (const [username, name, role, password] of [
    ['agent', 'Demo Agent', 'agent', agentPassword],
    ['manager', 'Demo Manager', 'manager', managerPassword],
  ]) {
    await db.query(
      `INSERT INTO staff_users (username, display_name, role, password_hash) VALUES ($1, $2, $3, $4)
       ON CONFLICT (username) DO UPDATE SET password_hash = excluded.password_hash`,
      [username, name, role, await hashPassword(password)],
    );
  }
  return orders.length;
}

module.exports = { seed };
