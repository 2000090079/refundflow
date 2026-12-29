const SwaggerParser = require('@apidevtools/swagger-parser');
const request = require('supertest');
const { buildSpec } = require('../src/openapi');
const { startApp } = require('./helpers');

const BASE = 'https://api.example.com';
const operations = (spec) =>
  Object.entries(spec.paths).flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, op]) => ({ path, method, ...op })));

describe('OpenAPI spec', () => {
  test.each([[undefined], ['orchestrate'], ['assistant']])('%s version is valid and meets the Orchestrate import rules', async (tag) => {
    const spec = buildSpec(BASE, tag);
    await SwaggerParser.validate(structuredClone(spec));
    expect(spec.openapi).toMatch(/^3\.0\./);
    expect(spec.servers).toEqual([{ url: BASE }]);
    for (const op of operations(spec)) {
      expect(op.operationId).toBeTruthy();
      expect(op.description).toBeTruthy();
    }
  });

  test('each caller only gets its own skills', () => {
    const ids = (tag) => operations(buildSpec(BASE, tag)).map((op) => op.operationId).sort();
    expect(ids('orchestrate')).toEqual(['checkRefundPolicy', 'createRefund', 'escalateToManager', 'lookupOrder', 'notifyCustomer']);
    expect(ids('assistant')).toEqual(['createCase', 'getCaseStatus', 'getRefundPolicy']);
    expect(JSON.stringify(buildSpec(BASE, 'orchestrate'))).not.toContain('staffSession');
  });

  test('every documented endpoint exists and enforces the documented access', async () => {
    const t = await startApp();
    const callers = { orchestrate: t.orchestrator, assistant: t.assistant, staff: t.agent };
    for (const op of operations(buildSpec(BASE)).filter((o) => o.operationId !== 'login')) {
      const path = op.path.replace('{id}', op.path.startsWith('/orders') ? 'RF-1001' : 'CASE-999999').replace('{photoId}', '1');
      expect((await request(t.app)[op.method](path)).status).toBe(401);
      for (const [tag, call] of Object.entries(callers)) {
        const { status } = await call(op.method, path);
        expect([op.operationId, tag, status === 403]).toEqual([op.operationId, tag, !op.tags.includes(tag)]);
      }
    }
    const served = await request(t.app).get('/openapi/orchestrate.json');
    expect(served.body).toEqual(buildSpec(BASE, 'orchestrate'));
    await t.stop();
  });
});
