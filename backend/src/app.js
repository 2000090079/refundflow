const { randomUUID } = require('node:crypto');
const express = require('express');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const { z } = require('zod');
const cases = require('./cases');
const schemas = require('./schemas');
const store = require('./store');
const { allow, issueToken, SESSION_HOURS } = require('./auth');
const { buildSpec } = require('./openapi');
const { buildFacts, evaluatePolicy } = require('./policy/engine');
const { hashPassword, verifyPassword } = require('./passwords');
const { HttpError, notFound } = require('./errors');
const { createPipeline } = require('./ai/pipeline');
const { getPhoto } = require('./photos');
const { publicRoutes } = require('./public');
const { dashboardRoutes } = require('./dashboard');
const { getMetrics } = require('./metrics');

// Paths only: query strings can hold an email address, and bodies hold messages.
function requestLog(log) {
  return (req, res, next) => {
    const started = process.hrtime.bigint();
    const { path } = req;
    req.id = randomUUID();
    res.set('X-Request-Id', req.id);
    res.on('finish', () => {
      log({
        level: 'info', requestId: req.id, method: req.method, path, status: res.statusCode,
        caller: req.actor?.type ?? null, ms: Number((process.hrtime.bigint() - started) / 1_000_000n),
      });
    });
    next();
  };
}

const limiter = (windowMs, limit) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: () => {
      throw new HttpError(429, 'rate_limited', 'Too many requests, try again shortly');
    },
  });

function createApp({ pool, config, model = null, log = (entry) => console.log(JSON.stringify(entry)), limits = {} }) {
  const app = express();
  const pipeline = createPipeline({ pool, model, log });
  app.locals.pipeline = pipeline;
  const only = (...types) => allow(config, ...types);
  const sendRecord = (res, { created, record }) => res.status(created ? 201 : 200).json(record);
  // Compared against when a username is unknown, so both cases take equal time.
  const decoyHash = hashPassword(randomUUID());

  app.set('trust proxy', config.TRUST_PROXY);
  app.use(requestLog(log), helmet());

  // Hosts call this every few seconds, so it must not wake a sleeping database.
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));

  app.use(limiter(60_000, limits.api ?? 120));

  app.get('/health/db', async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  });
  app.use(express.json({ limit: '50kb' }));

  app.get('/openapi.json', (_req, res) => res.json(buildSpec(config.PUBLIC_BASE_URL)));
  app.get('/openapi/orchestrate.json', (_req, res) => res.json(buildSpec(config.PUBLIC_BASE_URL, 'orchestrate')));
  app.get('/openapi/assistant.json', (_req, res) => res.json(buildSpec(config.PUBLIC_BASE_URL, 'assistant')));

  app.use(dashboardRoutes(config, config.DASHBOARD_FOLDER));
  app.use(publicRoutes({ pool, config, pipeline, limiter, limits }));

  app.get('/policy', only('assistant', 'staff'), async (_req, res) => {
    res.json({ rules: (await store.getRules(pool)).map((r) => r.text) });
  });

  app.post('/auth/login', limiter(15 * 60_000, limits.login ?? 10), async (req, res) => {
    const { username, password } = schemas.login.parse(req.body);
    const user = await store.one(pool, 'SELECT * FROM staff_users WHERE username = $1', [username]);
    const valid = await verifyPassword(password, user?.password_hash ?? (await decoyHash));
    if (!user || !valid) throw new HttpError(401, 'invalid_login', 'Wrong username or password');
    res.json({
      token: issueToken(user, config.SESSION_SECRET),
      expiresInSeconds: SESSION_HOURS * 3600,
      user: { username: user.username, displayName: user.display_name, role: user.role },
    });
  });

  app.get('/orders/:id', only('orchestrator', 'staff'), async (req, res) => {
    const order = await store.getOrder(pool, schemas.orderParams.parse(req.params).id);
    if (!order) throw notFound('Order');
    res.json(order);
  });

  app.post('/policy/check', only('orchestrator', 'staff'), async (req, res) => {
    const input = schemas.policyCheck.parse(req.body);
    if (input.caseId) return res.json(await cases.checkCasePolicy(pool, req.actor, input.caseId));
    const order = await store.getOrder(pool, input.orderId);
    const result = evaluatePolicy(await store.getRules(pool), buildFacts({ order, ...input, reportedAt: new Date() }));
    await store.audit(pool, req.actor, 'policy_checked', null, {
      orderId: input.orderId, outcome: result.outcome, rule: result.decidingRule?.id ?? null,
    });
    return res.json(result);
  });

  app.post('/cases', only('assistant', 'staff'), async (req, res) => {
    const input = schemas.newCase.parse(req.body);
    if (req.actor.type === 'assistant') await cases.checkDailyLimit(pool, limits.daily);
    const created = await cases.createCase(pool, req.actor, input);
    pipeline.start(created.id);
    res.status(201).json(created);
  });

  app.get('/cases', only('staff'), async (req, res) => {
    res.json(await cases.listCases(pool, schemas.listCases.parse(req.query)));
  });

  app.get('/cases/:id', only('staff'), async (req, res) => {
    res.json(await cases.getCaseDetail(pool, schemas.caseParams.parse(req.params).id));
  });

  app.get('/cases/:id/status', only('assistant'), async (req, res) => {
    const { id } = schemas.caseParams.parse(req.params);
    res.json(await cases.getCustomerStatus(pool, id, schemas.statusQuery.parse(req.query).email));
  });

  app.get('/cases/:id/photos/:photoId', only('staff'), async (req, res) => {
    const { id, photoId } = schemas.photoParams.parse(req.params);
    const photo = await getPhoto(pool, id, photoId);
    res.set('Cache-Control', 'private, no-store').type(photo.contentType).send(photo.data);
  });

  app.patch('/cases/:id', only('staff'), async (req, res) => {
    const { id } = schemas.caseParams.parse(req.params);
    res.json(await cases.updateCase(pool, req.actor, id, schemas.updateCase.parse(req.body)));
  });

  app.post('/cases/:id/analysis', only('staff'), async (req, res) => {
    const { id } = schemas.caseParams.parse(req.params);
    await pipeline.analyse(id);
    res.json(await cases.getCaseDetail(pool, id));
  });

  app.post('/cases/:id/draft', only('staff'), async (req, res) => {
    const { id } = schemas.caseParams.parse(req.params);
    await pipeline.writeDraft(id);
    res.json(await cases.getCaseDetail(pool, id));
  });

  app.post('/cases/:id/question', only('staff'), async (req, res) => {
    const { id } = schemas.caseParams.parse(req.params);
    res.json(await cases.askCustomer(pool, req.actor, id, schemas.question.parse(req.body)));
  });

  app.get('/metrics', only('staff'), async (_req, res) => {
    res.json({
      ...(await getMetrics(pool)),
      services: { model: model?.model ?? null, customerChat: config.CUSTOMER_CHAT_MODE },
    });
  });

  app.post('/escalations', only('orchestrator', 'staff'), async (req, res) => {
    sendRecord(res, await cases.escalate(pool, req.actor, schemas.escalation.parse(req.body)));
  });

  app.post('/refunds', only('orchestrator', 'staff'), async (req, res) => {
    sendRecord(res, await cases.createRefund(pool, req.actor, schemas.caseRef.parse(req.body)));
  });

  app.post('/notifications', only('orchestrator', 'staff'), async (req, res) => {
    sendRecord(res, await cases.notifyCustomer(pool, req.actor, schemas.caseRef.parse(req.body)));
  });

  app.use(() => {
    throw notFound('Endpoint');
  });

  app.use((err, req, res, _next) => {
    const send = (status, code, message, details) => res.status(status).json({ error: { code, message, details } });

    if (err instanceof HttpError) return send(err.status, err.code, err.message);
    if (err instanceof z.ZodError) {
      const details = err.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
      return send(400, 'invalid_request', 'The request is not valid', details);
    }
    if (err.status >= 400 && err.status < 500) return send(err.status, 'invalid_request', 'The request could not be read');

    log({ level: 'error', requestId: req.id, error: err.name, code: err.code, message: err.message });
    return send(500, 'internal_error', 'Something went wrong');
  });

  return app;
}

module.exports = { createApp };
