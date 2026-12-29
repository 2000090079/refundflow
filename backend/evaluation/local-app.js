// Runs the real app on a throwaway local database, with the real model.
const { createApp } = require('../src/app');
const { loadConfig } = require('../src/config');
const { createGranite } = require('../src/ai/granite');
const { createFreshDatabase } = require('../scripts/fresh-db');

const DATABASE = process.env.EVAL_DATABASE_URL ?? 'postgresql://refundflow:refundflow@localhost:5433/refundflow_eval';
const LIMITS = { api: 10_000, login: 100, submit: 1000, lookup: 1000, daily: 1000 };

async function startLocalApp({ passwords, port = 0, wrapModel = (m) => m, mount = () => {} }) {
  const config = { ...loadConfig(), CUSTOMER_CHAT_MODE: 'local', PUBLIC_BASE_URL: 'http://localhost', TRUST_PROXY: 0 };
  if (!config.WATSONX_API_KEY) throw new Error('Set the WATSONX values in .env first');
  const pool = await createFreshDatabase(DATABASE, passwords);
  const app = createApp({
    pool, config, limits: LIMITS, model: wrapModel(createGranite(config)),
    log: (entry) => { if (entry.level === 'error') console.error(JSON.stringify(entry)); },
  });
  const outer = require('express')();
  mount(outer, pool);
  outer.use(app);
  const server = await new Promise((resolve, reject) => {
    const s = outer.listen(port, '127.0.0.1', (err) => (err ? reject(err) : resolve(s)));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, path, body, headers = {}) {
    const res = await fetch(base + path, {
      method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  }
  return {
    base, pool, call,
    pipeline: app.locals.pipeline,
    asChat: { 'X-API-Key': config.ASSISTANT_API_KEY },
    asOrchestrator: { 'X-API-Key': config.ORCHESTRATOR_API_KEY },
    async stop() {
      server.closeAllConnections();
      await new Promise((resolve) => { server.close(resolve); });
      await pool.end();
    },
  };
}

module.exports = { startLocalApp };
