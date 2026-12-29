const request = require('supertest');
const { createApp } = require('../src/app');
const { createPool } = require('../src/db');
const orders = require('../db/seed-orders.json');

const passwords = { agent: 'test-agent-password', manager: 'test-manager-password' };
const keys = { orchestrator: 'o'.repeat(32), assistant: 'a'.repeat(32) };
const config = {
  PUBLIC_BASE_URL: 'https://api.example.com',
  ORCHESTRATOR_API_KEY: keys.orchestrator,
  ASSISTANT_API_KEY: keys.assistant,
  SESSION_SECRET: 's'.repeat(32),
  TRUST_PROXY: 0,
  CUSTOMER_CHAT_MODE: 'local',
};

async function startApp(limits = { api: 10_000, login: 100, submit: 100, lookup: 100, daily: 1000 }, model = null, overrides = {}) {
  const pool = createPool(process.env.TEST_DATABASE_URL);
  const logs = [];
  const app = createApp({ pool, config: { ...config, ...overrides }, limits, model, log: (entry) => logs.push(entry) });

  const as = (header, value) => (method, path, body) => {
    const call = request(app)[method](path).set(header, value);
    return body ? call.send(body) : call;
  };
  const login = async (username) => {
    const res = await request(app).post('/auth/login').send({ username, password: passwords[username] });
    return as('Authorization', `Bearer ${res.body.token}`);
  };

  const assistant = as('X-API-Key', keys.assistant);
  // Opens a case as the real owner of the order unless told otherwise.
  const openCase = async (orderId, fields = {}) => {
    const owner = orders.find((o) => o.id === orderId)?.email ?? 'nobody@example.com';
    const res = await assistant('post', '/cases', {
      customerEmail: owner, message: 'Please refund my order', orderId,
      reason: 'damaged', itemCondition: 'damaged', ...fields,
    });
    if (res.status !== 201) throw new Error(JSON.stringify(res.body));
    return res.body.id;
  };

  return {
    app, pool, logs, as, assistant, openCase,
    orchestrator: as('X-API-Key', keys.orchestrator),
    agent: await login('agent'),
    manager: await login('manager'),
    stop: () => pool.end(),
  };
}

const approve = { decision: { action: 'approve', reply: 'Your refund is approved.' } };
const reject = { decision: { action: 'reject', reply: 'Sorry, we cannot refund this order.' } };

module.exports = { startApp, passwords, config, approve, reject };
