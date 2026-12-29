const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const request = require('supertest');
const { startApp, approve, reject } = require('./helpers');

const code = (res) => [res.status, res.body.error?.code];
const model = {
  model: 'fake-model',
  async chat({ name }) {
    const answers = {
      extraction: { orderId: 'RF-1024', reason: null, itemCondition: 'damaged', requestedAction: 'refund', sentiment: 'neutral' },
      classification: { category: 'damaged' },
      draft: { reply: 'Hi Meera, your refund of ₹2,899 has been approved.' },
    };
    return { text: JSON.stringify(answers[name]), inputTokens: 1, outputTokens: 1 };
  },
};

let t;
beforeAll(async () => { t = await startApp(undefined, model); });
afterAll(() => t.stop());

// RF-1024 is ₹2,899 and eligible; the fake model reads it from every message.
const open = async (message = 'RF-1024 arrived damaged, refund please', fields = {}) => {
  const id = await t.openCase('RF-1024', { message, orderId: null, reason: null, itemCondition: null, ...fields });
  await t.app.locals.pipeline.idle();
  return id;
};
const detail = async (id) => (await t.agent('get', `/cases/${id}`)).body;

describe('queue', () => {
  test('shows the item, counts every status and filters', async () => {
    const id = await open();
    const all = (await t.agent('get', '/cases?limit=100')).body;
    expect(all.cases.find((c) => c.id === id)).toMatchObject({
      itemName: 'Pressure cooker', amountInr: 2899, status: 'awaiting_approval', recommendation: 'approve', waitingForCustomer: false,
    });
    expect(all.total).toBe(Object.values(all.counts).reduce((a, b) => a + b, 0));
    const waiting = (await t.agent('get', '/cases?status=awaiting_approval&limit=100')).body;
    expect(waiting.total).toBe(all.counts.awaiting_approval);
    expect(waiting.cases.every((c) => c.status === 'awaiting_approval')).toBe(true);
  });

  test("another customer's order is not shown", async () => {
    const id = await open(undefined, { customerEmail: 'someone.else@example.com' });
    expect((await t.agent('get', '/cases?limit=100')).body.cases.find((c) => c.id === id)).toMatchObject({ itemName: null, amountInr: null });
  });
});

describe('questions to the customer', () => {
  const status = (caseId, email) => request(t.app).post('/public/status').send({ caseId, email });
  const answer = (id, email, message = 'The order is RF-1024') => request(t.app).post(`/public/cases/${id}/details`).send({ email, message });

  test('the customer sees the question, answers once, and the message is read again', async () => {
    const email = 'meera.iyer@example.com';
    const id = await open('It broke, refund please', { customerEmail: email });
    expect((await detail(id)).orderId).toBeNull();
    expect(code(await answer(id, email))).toEqual([409, 'no_question']);

    const asked = await t.agent('post', `/cases/${id}/question`, { message: 'Which order is it?' });
    expect(asked.body).toMatchObject({ status: 'new', question: 'Which order is it?' });
    expect((await status(id, email)).body).toMatchObject({ status: 'received', reply: 'Which order is it?', needsReply: true });

    expect(code(await answer(id, 'someone@example.com'))).toEqual([404, 'not_found']);
    expect((await answer(id, email)).status).toBe(201);
    await t.app.locals.pipeline.idle();
    const after = await detail(id);
    expect(after).toMatchObject({ orderId: 'RF-1024', question: null, status: 'awaiting_approval' });
    expect(after.message).toBe('It broke, refund please\n\nAdded later: The order is RF-1024');
    expect((await status(id, email)).body).toMatchObject({ reply: null, needsReply: false });
    expect(code(await answer(id, email))).toEqual([409, 'no_question']);
    expect(JSON.stringify([t.logs, after.auditTrail])).not.toContain('It broke');
  });

  test('a decided case cannot be asked about, and machines cannot ask', async () => {
    const id = await open();
    await t.agent('patch', `/cases/${id}`, reject);
    expect(code(await t.agent('post', `/cases/${id}/question`, { message: 'Hello?' }))).toEqual([409, 'already_decided']);
    expect((await t.orchestrator('post', `/cases/${id}/question`, { message: 'Hello?' })).status).toBe(403);
  });
});

describe('decisions and metrics', () => {
  test('an unchanged approval draft cannot be sent as a rejection', async () => {
    const id = await open();
    const { draftReply } = await detail(id);
    const res = await t.agent('patch', `/cases/${id}`, { decision: { action: 'reject', reply: draftReply } });
    expect(code(res)).toEqual([409, 'reply_does_not_fit']);
    expect((await detail(id)).decision).toBeNull();
  });

  test('counts what people did with the suggestions', async () => {
    const before = (await t.agent('get', '/metrics')).body;

    const accepted = await open();
    const { draftReply } = await detail(accepted);
    await t.agent('patch', `/cases/${accepted}`, { decision: { action: 'approve', reply: draftReply, handlingSeconds: 40 } });

    const edited = await open();
    await t.agent('patch', `/cases/${edited}`, { requestedAction: 'return', itemCondition: null });
    await t.agent('patch', `/cases/${edited}`, { itemCondition: 'damaged' });
    await t.agent('post', `/cases/${edited}/draft`);
    await t.agent('patch', `/cases/${edited}`, { decision: { ...approve.decision, handlingSeconds: 80 } });

    const rejected = await open();
    await t.agent('patch', `/cases/${rejected}`, reject);

    const after = (await t.agent('get', '/metrics')).body;
    const gained = (pick) => {
      const [a, b] = [pick(before), pick(after)];
      return Object.fromEntries(Object.keys(b).map((k) => [k, b[k] - a[k]]));
    };
    expect(gained((m) => m.suggestions.drafts)).toEqual({ accepted: 1, edited: 1, rejected: 1 });
    expect(gained((m) => m.suggestions.fields)).toEqual({ accepted: 11, edited: 1, rejected: 0 });
    expect(after.handled - before.handled).toBe(3);
    expect(after).toMatchObject({ timedCases: 2, averageHandlingSeconds: 60, services: { model: 'fake-model', customerChat: 'local' } });
    expect((await t.orchestrator('get', '/metrics')).status).toBe(403);
  });

  test('works with no decisions at all', async () => {
    const { getMetrics } = require('../src/metrics');
    const client = await t.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM decisions');
      expect(await getMetrics(client)).toMatchObject({ handled: 0, averageHandlingSeconds: null, suggestions: { drafts: { accepted: 0 } } });
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});

describe('dashboard page', () => {
  test('is served with a strict content policy, and its absence breaks nothing', async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'dashboard-'));
    const missing = await startApp(undefined, null, { DASHBOARD_FOLDER: folder });
    expect((await request(missing.app).get('/staff/')).status).toBe(404);
    expect((await request(missing.app).get('/health')).status).toBe(200);
    await missing.stop();

    fs.writeFileSync(path.join(folder, 'index.html'), '<title>Staff</title>');
    const built = await startApp(undefined, null, { DASHBOARD_FOLDER: folder });
    const page = await request(built.app).get('/staff/');
    await built.stop();
    fs.rmSync(folder, { recursive: true });
    expect([page.status, page.text, page.headers['cache-control']]).toEqual([200, '<title>Staff</title>', 'no-cache']);
    expect(page.headers['content-security-policy']).toContain("script-src 'self';");
    expect(page.headers['content-security-policy']).toContain("style-src 'self';");
  });
});
