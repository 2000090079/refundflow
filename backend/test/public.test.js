const { generateKeyPairSync } = require('node:crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { loadConfig } = require('../src/config');
const { startApp, config, reject } = require('./helpers');

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50, 1)]);
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const chat = {
  CUSTOMER_CHAT_MODE: 'orchestrate_chat',
  WXO_ORCHESTRATION_ID: 'org_orch',
  WXO_HOST_URL: 'https://dl.watson-orchestrate.ibm.com',
  WXO_CRN: 'crn:v1:test',
  WXO_CHAT_AGENT_ID: 'agent-1',
  WXO_CHAT_AGENT_ENV_ID: 'env-1',
  WXO_EMBED_PRIVATE_KEY: Buffer.from(privateKey).toString('base64'),
};

describe('demo page', () => {
  let t;
  beforeAll(async () => { t = await startApp(); });
  afterAll(() => t.stop());

  const email = 'diya.nair@example.com';
  const submit = async (body = {}) =>
    request(t.app).post('/public/cases').send({ customerEmail: email, message: 'My kurta arrived torn', orderId: 'RF-1002', ...body });
  const upload = (id, data, { as = email, type = 'image/png' } = {}) =>
    request(t.app).post(`/public/cases/${id}/photos`).set('Content-Type', type).set('X-Customer-Email', as).send(data);

  test('the page loads with a strict content policy', async () => {
    const res = await request(t.app).get('/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('Fictional demo');
    expect(res.headers['content-security-policy']).toContain("script-src 'self';");
  });

  test('a visitor can open a case and see its progress', async () => {
    const created = await submit();
    expect(created.status).toBe(201);
    const status = (as) => request(t.app).post('/public/status').send({ caseId: created.body.id, email: as });
    expect((await status(email)).body).toMatchObject({ status: 'received', reply: null });
    expect((await status('someone@example.com')).status).toBe(404);
  });

  test('a visitor cannot set the reason or other fields', async () => {
    expect((await submit({ reason: 'damaged' })).status).toBe(400);
    expect((await submit({ message: 'short' })).status).toBe(400);
  });

  test('photos are checked, limited and visible to staff only', async () => {
    const { id } = (await submit()).body;
    expect((await upload(id, png, { as: 'someone@example.com' })).status).toBe(404);
    expect((await upload(id, Buffer.from('<svg onload=alert(1)>'))).status).toBe(415);
    expect((await upload(id, Buffer.from('x'), { type: 'text/html' })).status).toBe(415);
    expect((await upload(id, Buffer.concat([png, Buffer.alloc(2 * 1024 * 1024)]))).status).toBe(413);
    for (let i = 1; i <= 3; i += 1) expect((await upload(id, png, { type: 'image/jpeg' })).body.photos).toBe(i);
    expect((await upload(id, png)).body.error.code).toBe('too_many_photos');

    const { photos } = (await t.agent('get', `/cases/${id}`)).body;
    expect(photos).toHaveLength(3);
    const path = `/cases/${id}/photos/${photos[0].id}`;
    expect((await request(t.app).get(path)).status).toBe(401);
    expect((await t.assistant('get', path)).status).toBe(403);
    const image = await t.agent('get', path);
    expect(image.headers['content-type']).toBe('image/png');
    expect(image.headers['x-content-type-options']).toBe('nosniff');
    expect(image.body.equals(png)).toBe(true);

    const other = (await submit()).body.id;
    expect((await t.agent('get', `/cases/${other}/photos/${photos[0].id}`)).status).toBe(404);
  });

  test('a decided case takes no more photos', async () => {
    const { id } = (await submit()).body;
    await t.agent('patch', `/cases/${id}`, reject);
    expect((await upload(id, png)).status).toBe(409);
  });

  test('the daily limit protects the model allowance', async () => {
    const limited = await startApp({ api: 1000, login: 100, submit: 100, lookup: 100, daily: 0 });
    const res = await request(limited.app).post('/public/cases').send({ customerEmail: email, message: 'My kurta arrived torn' });
    const viaChat = await limited.assistant('post', '/cases', { customerEmail: email, message: 'My kurta arrived torn' });
    await limited.stop();
    expect([res.status, res.body.error.code]).toEqual([429, 'daily_limit']);
    expect([viaChat.status, viaChat.body.error.code]).toEqual([429, 'daily_limit']);
  });

  test('there is no chat token in form mode', async () => {
    expect((await request(t.app).post('/public/chat-token')).status).toBe(404);
    expect((await request(t.app).get('/public/config')).body).toMatchObject({ mode: 'local', chat: null });
  });
});

describe('embedded Orchestrate chat', () => {
  let t;
  beforeAll(async () => { t = await startApp(undefined, null, chat); });
  afterAll(() => t.stop());

  test('tokens are signed, short-lived and different for each visitor', async () => {
    const get = async () => jwt.verify((await request(t.app).post('/public/chat-token')).body.token, publicKey, { algorithms: ['RS256'] });
    const [one, two] = [await get(), await get()];
    expect(one.sub).not.toBe(two.sub);
    expect(one.exp - one.iat).toBeLessThanOrEqual(7100);
  });

  test('the page gets the chat settings but never the private key', async () => {
    const res = await request(t.app).get('/public/config');
    expect(res.body.chat).toEqual({
      orchestrationID: 'org_orch', hostURL: chat.WXO_HOST_URL, crn: 'crn:v1:test', agentId: 'agent-1', agentEnvironmentId: 'env-1',
    });
    expect(res.text).not.toContain(chat.WXO_EMBED_PRIVATE_KEY.slice(0, 40));
    expect((await request(t.app).get('/')).headers['content-security-policy']).toContain(chat.WXO_HOST_URL);
  });

  test('missing or malformed chat settings stop the app with a clear reason', () => {
    const base = { ...config, DATABASE_URL: 'postgresql://a/b' };
    expect(() => loadConfig({ ...base, ...chat })).not.toThrow();
    expect(() => loadConfig({ ...base, ...chat, WXO_CRN: '' })).toThrow('CUSTOMER_CHAT_MODE=orchestrate_chat needs');
    expect(() => loadConfig({ ...base, ...chat, WXO_EMBED_PRIVATE_KEY: 'bm90IGEga2V5' })).toThrow('RSA private key');
  });
});
