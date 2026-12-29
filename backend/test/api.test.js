const request = require('supertest');
const { startApp, approve, reject, passwords } = require('./helpers');

let t;
beforeAll(async () => { t = await startApp(); });
afterAll(() => t.stop());

const code = (res) => [res.status, res.body.error?.code];

describe('access', () => {
  test('rejects missing, wrong and forged credentials', async () => {
    const forged = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from('{"sub":"1","role":"manager"}').toString('base64url')}.`;
    expect((await request(t.app).get('/orders/RF-1001')).status).toBe(401);
    expect((await t.as('X-API-Key', 'wrong')('get', '/orders/RF-1001')).status).toBe(401);
    expect((await t.as('Authorization', `Bearer ${forged}`)('get', '/cases')).status).toBe(401);
  });

  test('machines cannot read or decide cases', async () => {
    const id = await t.openCase('RF-1001');
    for (const machine of [t.orchestrator, t.assistant]) {
      expect((await machine('patch', `/cases/${id}`, approve)).status).toBe(403);
      expect((await machine('get', `/cases/${id}`)).status).toBe(403);
      expect((await machine('get', '/cases')).status).toBe(403);
    }
  });

  test('the chat cannot use the refund skills', async () => {
    for (const path of ['/refunds', '/notifications', '/escalations', '/policy/check']) {
      expect((await t.assistant('post', path, { caseId: 'CASE-1001' })).status).toBe(403);
    }
    expect((await t.assistant('get', '/orders/RF-1001')).status).toBe(403);
  });

  test('login gives the same answer for a wrong password and an unknown user', async () => {
    const attempt = (body) => request(t.app).post('/auth/login').send(body);
    const wrong = await attempt({ username: 'agent', password: 'nope' });
    const unknown = await attempt({ username: 'ghost', password: 'nope' });
    expect(code(wrong)).toEqual([401, 'invalid_login']);
    expect(unknown.body).toEqual(wrong.body);
  });
});

describe('orders and policy', () => {
  test('looks up an order without exposing the email', async () => {
    const res = await t.orchestrator('get', '/orders/rf-1001');
    expect(res.body).toMatchObject({ id: 'RF-1001', itemName: 'Wireless earbuds', amountInr: 2499, status: 'delivered' });
    expect(JSON.stringify(res.body)).not.toContain('@');
    expect((await t.orchestrator('get', '/orders/RF-9999')).status).toBe(404);
    expect((await t.orchestrator('get', '/orders/1;DROP')).status).toBe(400);
  });

  test('seeded orders land on the right side of the day limits', async () => {
    const check = async (orderId) =>
      (await t.orchestrator('post', '/policy/check', { orderId, reason: 'damaged', itemCondition: 'damaged' })).body;
    expect((await check('RF-1007')).decidingRule.id).toBe('R7'); // day 30
    expect((await check('RF-1008')).decidingRule.id).toBe('R3'); // day 31
  });

  test('a caller cannot supply its own facts for a case', async () => {
    const id = await t.openCase('RF-1002');
    const res = await t.orchestrator('post', '/policy/check', { caseId: id, reason: 'damaged' });
    expect(code(res)).toEqual([400, 'invalid_request']);
  });

  test("another customer's order counts as not found", async () => {
    const id = await t.openCase('RF-1002', { customerEmail: 'someone.else@example.com' });
    const res = await t.orchestrator('post', '/policy/check', { caseId: id });
    expect(res.body).toMatchObject({ outcome: 'not_eligible', decidingRule: { id: 'R1' } });
    expect((await t.agent('get', `/cases/${id}`)).body.order).toBeNull();
  });

  test('a case without an order ID needs information', async () => {
    const id = await t.openCase('RF-1002', { orderId: null });
    expect((await t.orchestrator('post', '/policy/check', { caseId: id })).body).toMatchObject({
      outcome: 'needs_information', missingFields: ['orderId'],
    });
    expect(code(await t.agent('patch', `/cases/${id}`, approve))).toEqual([409, 'policy_not_met']);
  });
});

describe('human approval gate', () => {
  test('nothing happens before a person decides', async () => {
    const id = await t.openCase('RF-1003');
    await t.orchestrator('post', '/policy/check', { caseId: id });
    for (const path of ['/refunds', '/notifications']) {
      expect(code(await t.orchestrator('post', path, { caseId: id }))).toEqual([409, 'human_decision_required']);
    }
  });

  test('an approved case runs to the end, once', async () => {
    const id = await t.openCase('RF-1024');
    const { body: policy } = await t.orchestrator('post', '/policy/check', { caseId: id });
    expect(policy).toMatchObject({ outcome: 'eligible', requiredApprover: 'agent' });
    expect((await t.agent('patch', `/cases/${id}`, approve)).body).toMatchObject({
      status: 'decided', decision: { action: 'approve', decidedBy: 'agent', replyEdited: null },
    });

    expect(code(await t.orchestrator('post', '/notifications', { caseId: id }))).toEqual([409, 'refund_not_created']);
    const refund = await t.orchestrator('post', '/refunds', { caseId: id });
    expect([refund.status, refund.body.amountInr]).toEqual([201, 2899]);
    expect((await t.orchestrator('post', '/refunds', { caseId: id })).status).toBe(200);
    expect((await t.orchestrator('post', '/notifications', { caseId: id })).status).toBe(201);
    expect((await t.orchestrator('post', '/notifications', { caseId: id })).status).toBe(200);

    const { body: final } = await t.agent('get', `/cases/${id}`);
    expect(final).toMatchObject({ status: 'closed', order: { status: 'refunded' }, notification: { message: approve.decision.reply } });
    expect(final.auditTrail.map((e) => [e.actorType, e.event])).toEqual([
      ['assistant', 'case_created'], ['orchestrator', 'policy_checked'], ['staff', 'policy_checked'],
      ['staff', 'decision_recorded'], ['orchestrator', 'refund_created'], ['orchestrator', 'customer_notified'],
    ]);
  });

  test('callers cannot choose the amount or the message', async () => {
    const id = await t.openCase('RF-1005');
    expect((await t.orchestrator('post', '/refunds', { caseId: id, amountInr: 1 })).status).toBe(400);
    expect((await t.orchestrator('post', '/notifications', { caseId: id, message: 'hi' })).status).toBe(400);
  });

  test('nobody can approve what the policy refuses, but it can be rejected', async () => {
    const id = await t.openCase('RF-1028'); // delivered 45 days ago
    expect(code(await t.manager('patch', `/cases/${id}`, approve))).toEqual([409, 'policy_not_met']);
    expect((await t.agent('patch', `/cases/${id}`, reject)).status).toBe(200);
    expect(code(await t.orchestrator('post', '/refunds', { caseId: id }))).toEqual([409, 'not_approved']);
    expect((await t.orchestrator('post', '/notifications', { caseId: id })).status).toBe(201);
  });

  test('over 5,000 only a manager can decide', async () => {
    const id = await t.openCase('RF-1011'); // 5,001
    expect((await t.agent('patch', `/cases/${id}`, approve)).status).toBe(403);
    expect((await t.agent('patch', `/cases/${id}`, reject)).status).toBe(403);
    expect((await t.manager('patch', `/cases/${id}`, approve)).status).toBe(200);
  });

  test('an escalated case waits for a manager, whatever the amount', async () => {
    const id = await t.openCase('RF-1009');
    const body = { caseId: id, reason: 'Customer disputes the photos' };
    expect((await t.agent('post', '/escalations', body)).status).toBe(201);
    expect((await t.agent('post', '/escalations', body)).status).toBe(200);
    await t.orchestrator('post', '/policy/check', { caseId: id });
    expect((await t.agent('get', `/cases/${id}`)).body.status).toBe('escalated');
    expect((await t.agent('patch', `/cases/${id}`, approve)).status).toBe(403);
    expect((await t.manager('patch', `/cases/${id}`, approve)).status).toBe(200);
  });

  test('a failed approval leaves no partial changes', async () => {
    const id = await t.openCase('RF-1006', { reason: 'damaged' });
    const res = await t.agent('patch', `/cases/${id}`, { reason: 'late_delivery', ...approve }); // day 15
    expect(code(res)).toEqual([409, 'policy_not_met']);
    expect((await t.agent('get', `/cases/${id}`)).body).toMatchObject({ reason: 'damaged', status: 'new', decision: null });
  });

  test('a decision is final', async () => {
    const id = await t.openCase('RF-1023');
    await t.agent('patch', `/cases/${id}`, reject);
    expect(code(await t.agent('patch', `/cases/${id}`, approve))).toEqual([409, 'already_decided']);
    expect(code(await t.agent('patch', `/cases/${id}`, { reason: 'other' }))).toEqual([409, 'already_decided']);
  });

  test('two approved cases for one order give one refund, even at the same moment', async () => {
    const ids = [await t.openCase('RF-1025'), await t.openCase('RF-1025')];
    for (const id of ids) expect((await t.agent('patch', `/cases/${id}`, approve)).status).toBe(200);
    const results = await Promise.all(ids.map((caseId) => t.orchestrator('post', '/refunds', { caseId })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  test('retrying one refund at the same moment records it once', async () => {
    const id = await t.openCase('RF-1026');
    await t.agent('patch', `/cases/${id}`, approve);
    const results = await Promise.all([1, 2, 3].map(() => t.orchestrator('post', '/refunds', { caseId: id })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 201]);
  });
});

describe('cases', () => {
  test('correcting a field reruns the policy and is logged', async () => {
    const id = await t.openCase('RF-1027', { reason: null });
    const res = await t.agent('patch', `/cases/${id}`, { reason: 'damaged' });
    expect(res.body).toMatchObject({ status: 'awaiting_approval', recommendation: 'approve' });
    expect(res.body.auditTrail.find((e) => e.event === 'fields_edited').details).toEqual({
      changes: { reason: { from: null, to: 'damaged' } },
    });
  });

  test('changing facts clears the draft; editing the draft is recorded', async () => {
    const id = await t.openCase('RF-1032');
    const setDraft = () => t.pool.query("UPDATE cases SET draft_reply = 'Draft' WHERE id = $1", [id]);
    await setDraft();
    expect((await t.agent('patch', `/cases/${id}`, { reason: 'wrong_item' })).body.draftReply).toBeNull();
    await setDraft();
    expect((await t.agent('patch', `/cases/${id}`, approve)).body.decision.replyEdited).toBe(true);
  });

  test('lists by status without message text', async () => {
    await t.openCase('RF-1034', { message: 'unique-secret-text' });
    const res = await t.agent('get', '/cases?status=new&limit=100');
    expect(res.body.total).toBe(res.body.cases.length);
    expect(new Set(res.body.cases.map((c) => c.status))).toEqual(new Set(['new']));
    expect(JSON.stringify(res.body)).not.toContain('unique-secret-text');
    expect((await t.agent('get', '/cases?status=nope')).status).toBe(400);
  });

  test('customer status needs the matching email', async () => {
    const id = await t.openCase('RF-1034');
    const status = (email) => t.assistant('get', `/cases/${id}/status?email=${email}`);
    expect((await status('kavya.krishnan@example.com')).status).toBe(404);
    expect((await status('ISHITA.BOSE@EXAMPLE.COM')).body).toMatchObject({ id, status: 'received', reply: null });
  });

  test.each([
    ['no message', { customerEmail: 'a@example.com' }],
    ['bad email', { customerEmail: 'nope', message: 'x' }],
    ['unknown reason', { customerEmail: 'a@example.com', message: 'x', reason: 'because' }],
    ['unknown field', { customerEmail: 'a@example.com', message: 'x', status: 'closed' }],
    ['unsafe photo link', { customerEmail: 'a@example.com', message: 'x', photoUrls: ['javascript:alert(1)'] }],
  ])('rejects a new case with %s', async (_name, body) => {
    expect(code(await t.assistant('post', '/cases', body))).toEqual([400, 'invalid_request']);
  });

  test('malformed JSON is a 400', async () => {
    const res = await t.assistant('post', '/cases').set('Content-Type', 'application/json').send('{oops');
    expect(code(res)).toEqual([400, 'invalid_request']);
  });
});

describe('records and limits', () => {
  test('the audit log cannot be changed', async () => {
    for (const sql of ["UPDATE audit_log SET event = 'x'", 'DELETE FROM audit_log', 'TRUNCATE audit_log']) {
      await expect(t.pool.query(sql)).rejects.toThrow('append-only');
    }
  });

  test('messages, emails and passwords never reach the logs or audit log', async () => {
    const id = await t.openCase('RF-1036', { message: 'my very private message' });
    await t.assistant('get', `/cases/${id}/status?email=private@example.com`);
    const { rows } = await t.pool.query('SELECT details FROM audit_log');
    const written = JSON.stringify([t.logs, rows]);
    expect(t.logs.length).toBeGreaterThan(0);
    for (const secret of ['private message', '@example.com', passwords.agent]) expect(written).not.toContain(secret);
  });

  test('too many requests get a 429', async () => {
    const limited = await startApp({ api: 4, login: 100 }); // two are used by the logins
    const statuses = [];
    for (let i = 0; i < 3; i += 1) statuses.push((await limited.orchestrator('get', '/orders/RF-1001')).status);
    await limited.stop();
    expect(statuses).toEqual([200, 200, 429]);
  });

  test('health checks work, and the frequent one never touches the database', async () => {
    const query = jest.spyOn(t.pool, 'query');
    expect((await request(t.app).get('/health')).body).toEqual({ status: 'ok' });
    expect(query).not.toHaveBeenCalled();
    expect((await request(t.app).get('/health/db')).body).toEqual({ status: 'ok' });
    expect(query).toHaveBeenCalledTimes(1);
    query.mockRestore();
  });
});
