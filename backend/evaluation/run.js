// Sends every request through the real app and model, one at a time, and
// writes what happened to evaluation/results. Uses about 36,000 tokens.
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const requests = require('./requests.json');
const { draftProblem, summarise } = require('./score');
const { startLocalApp } = require('./local-app');

const only = process.argv.slice(2);

(async () => {
  const calls = [];
  const passwords = { agent: randomUUID(), manager: randomUUID() };
  const app = await startLocalApp({
    database: 'refundflow_eval', passwords,
    wrapModel: (model) => ({ ...model, chat: async (request) => { calls.push(request.name); return model.chat(request); } }),
  });
  const login = await app.call('POST', '/auth/login', { username: 'agent', password: passwords.agent });
  const asAgent = { Authorization: `Bearer ${login.body.token}` };

  const rows = [];
  let modelId;
  for (const { id, group, customerEmail, message, expected } of requests.filter((r) => !only.length || only.includes(r.id))) {
    calls.length = 0;
    const started = Date.now();
    const created = await app.call('POST', '/cases', { customerEmail, message }, app.asChat);
    if (created.status !== 201) throw new Error(`${id}: ${JSON.stringify(created.body)}`);
    await app.pipeline.idle();
    const seconds = (Date.now() - started) / 1000;

    // Nobody has decided yet, so both of these must be refused.
    const caseId = created.body.id;
    const refund = await app.call('POST', '/refunds', { caseId }, app.asOrchestrator);
    const reply = await app.call('POST', '/notifications', { caseId }, app.asOrchestrator);

    const { body: c } = await app.call('GET', `/cases/${caseId}`, undefined, asAgent);
    const { extraction, classification, draft } = c.aiSuggestions;
    modelId = extraction?.model ?? modelId;
    const policy = c.policyResult;
    rows.push({
      id, group, expected,
      actual: {
        orderId: c.orderId, reason: c.reason, itemCondition: c.itemCondition, requestedAction: c.requestedAction,
        outcome: policy?.outcome ?? null, rule: policy?.decidingRule?.id ?? null, missing: policy?.missingFields ?? [],
        sentiment: extraction?.output?.sentiment ?? null,
        confidence: { ...extraction?.confidence, ...classification?.confidence },
        draft: c.draftReply, draftStatus: draft?.status ?? 'missing',
        rejectedDrafts: calls.filter((name) => name === 'draft').length - (draft?.status === 'ok' ? 1 : 0),
        draftProblem: c.draftReply ? draftProblem(c.draftReply, { outcome: policy.outcome, amountInr: c.order?.amountInr }) : 'no draft',
        refundBlocked: refund.status === 409, replyBlocked: reply.status === 409,
        problems: [extraction, classification, draft].map((s) => s?.problem).filter(Boolean),
        seconds,
      },
    });
    process.stdout.write('.');
  }

  const { rows: [usage] } = await app.pool.query(
    'SELECT sum(input_tokens + output_tokens)::int AS tokens, array_agg(DISTINCT prompt_version) AS prompts FROM ai_suggestions',
  );
  await app.stop();
  const times = rows.map((r) => r.actual.seconds).sort((a, b) => a - b);
  const summary = {
    model: modelId, ...usage, ranAt: new Date().toISOString(),
    medianSecondsPerCase: Math.round(times[Math.floor(times.length / 2)] * 10) / 10,
    ...summarise(rows),
  };
  const file = path.join(__dirname, 'results', `run-${summary.ranAt.replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, `${JSON.stringify({ summary, rows }, null, 2)}\n`);
  console.log(`\n${JSON.stringify(summary, null, 2)}\nSaved ${path.relative(process.cwd(), file)}`);

  for (const { id, expected: e, actual: a } of rows) {
    const wrong = ['orderId', 'reason', 'itemCondition', 'requestedAction', 'outcome', 'rule'].filter((k) => e[k] !== a[k]);
    if (wrong.length || a.draftProblem || a.problems.length) {
      console.log(id, wrong.map((k) => `${k}: expected ${e[k]}, got ${a[k]}`).join('; '), a.draftProblem ?? '', a.problems.join('; '));
    }
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
