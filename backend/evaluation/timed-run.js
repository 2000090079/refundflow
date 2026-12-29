// Times one person on the same ten cases, by hand and in the dashboard.
//   npm run timing            starts both on http://localhost:3200
//   npm run timing -- report  compares the saved times
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const orders = require('../db/seed-orders.json');
const rules = require('../src/policy/rules.json');
const { startLocalApp } = require('./local-app');
const { HAND_ORDER, DASHBOARD_ORDER, find, compare } = require('./timed-cases');

const PORT = 3200;
// For the throwaway local database only.
const passwords = { agent: 'local-timing-agent', manager: 'local-timing-manager' };

const file = (name) => path.join(__dirname, 'results', `timing-${name}.json`);
const read = (name) => (fs.existsSync(file(name)) ? JSON.parse(fs.readFileSync(file(name), 'utf8')) : []);
const write = (name, list) => fs.writeFileSync(file(name), `${JSON.stringify(list, null, 2)}\n`);

function handRoutes(outer) {
  const router = express.Router();
  router.use(express.static(path.join(__dirname, 'manual')));
  router.get('/data', (_req, res) => res.json({
    cases: HAND_ORDER.map((id) => ({ id, email: find(id).customerEmail, message: find(id).message })),
    done: read('hand').map((r) => r.id),
    today: Date.now(),
    orders,
    rules: rules.map((r) => r.text),
  }));
  router.post('/done', express.json(), (req, res) => {
    const { id, action, seconds, reply } = req.body;
    const done = read('hand');
    const valid = HAND_ORDER.includes(id) && ['approve', 'reject'].includes(action) && Number.isInteger(seconds) && reply?.trim();
    if (!valid || done.some((r) => r.id === id)) return res.status(400).json({ error: 'not saved' });
    write('hand', [...done, { id, action, seconds, reply: reply.trim(), at: new Date().toISOString() }]);
    return res.json({ saved: true });
  });
  outer.use('/by-hand', router);
}

async function start() {
  const app = await startLocalApp({ database: 'refundflow_timing_eval', passwords, port: PORT, mount: handRoutes });
  const ids = new Map();
  for (const id of DASHBOARD_ORDER) {
    const { customerEmail, message } = find(id);
    const { body } = await app.call('POST', '/cases', { customerEmail, message }, app.asChat);
    ids.set(body.id, id);
    await app.pipeline.idle();
  }
  console.log(`Ready: ${app.base}/by-hand/ and ${app.base}/staff/ (sign in as manager)`);

  // Keeps the newest dashboard times on disk while the person works.
  setInterval(async () => {
    const { rows } = await app.pool.query(
      `SELECT case_id AS case, action, handling_seconds AS seconds, reply_edited AS "replyEdited", created_at AS at
       FROM decisions WHERE handling_seconds IS NOT NULL ORDER BY created_at`,
    );
    if (rows.length) write('dashboard', rows.map(({ case: caseId, ...r }) => ({ id: ids.get(caseId), ...r })));
  }, 2000);
}

if (process.argv[2] === 'report') console.log(JSON.stringify(compare(read('hand'), read('dashboard')), null, 2));
else start().catch((err) => { console.error(err); process.exit(1); });
