// The customer demo page and the few endpoints it calls without an API key.
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const jwt = require('jsonwebtoken');
const cases = require('./cases');
const photos = require('./photos');
const schemas = require('./schemas');
const store = require('./store');
const { HttpError } = require('./errors');

const PAGE = { type: 'assistant', id: 'demo-page' };
const FIFTEEN_MINUTES = 15 * 60_000;
const TOKEN_SECONDS = 3600; // Orchestrate accepts at most 7100

function pagePolicy(config) {
  const chat = config.CUSTOMER_CHAT_MODE === 'orchestrate_chat'
    ? [config.WXO_HOST_URL, 'https://*.watson-orchestrate.ibm.com', 'https://*.watson-orchestrate.cloud.ibm.com']
    : [];
  return helmet({
    contentSecurityPolicy: {
      directives: {
        scriptSrc: ["'self'", ...chat],
        connectSrc: ["'self'", ...chat, ...(chat.length ? ['wss://*.watson-orchestrate.ibm.com', 'wss://*.watson-orchestrate.cloud.ibm.com'] : [])],
        styleSrc: ["'self'", ...(chat.length ? ["'unsafe-inline'", ...chat] : [])],
        fontSrc: ["'self'", ...chat],
        imgSrc: ["'self'", 'data:', 'blob:', ...chat],
        frameSrc: chat.length ? chat : ["'none'"],
        upgradeInsecureRequests: config.PUBLIC_BASE_URL.startsWith('https:') ? [] : null,
      },
    },
  });
}

function publicRoutes({ pool, config, pipeline, limiter, limits }) {
  const router = express.Router();
  const submitLimit = limiter(FIFTEEN_MINUTES, limits.submit ?? 10);
  const lookupLimit = limiter(FIFTEEN_MINUTES, limits.lookup ?? 30);

  router.get('/public/config', async (_req, res) => {
    const chat = config.CUSTOMER_CHAT_MODE === 'orchestrate_chat'
      ? {
        orchestrationID: config.WXO_ORCHESTRATION_ID,
        hostURL: config.WXO_HOST_URL,
        crn: config.WXO_CRN,
        agentId: config.WXO_CHAT_AGENT_ID,
        agentEnvironmentId: config.WXO_CHAT_AGENT_ENV_ID,
      }
      : null;
    res.json({ mode: config.CUSTOMER_CHAT_MODE, chat, policy: (await store.getRules(pool)).map((r) => r.text) });
  });

  // Each visitor gets a random identity. The private key never leaves the server.
  router.post('/public/chat-token', lookupLimit, (_req, res) => {
    if (config.CUSTOMER_CHAT_MODE !== 'orchestrate_chat') throw new HttpError(404, 'not_found', 'Chat is not enabled');
    const token = jwt.sign({}, Buffer.from(config.WXO_EMBED_PRIVATE_KEY, 'base64'), {
      algorithm: 'RS256', subject: `visitor-${randomUUID()}`, expiresIn: TOKEN_SECONDS,
    });
    res.set('Cache-Control', 'no-store').json({ token });
  });

  router.post('/public/cases', submitLimit, async (req, res) => {
    const input = schemas.publicCase.parse(req.body);
    // Each case uses model tokens, and the free allowance is shared by everyone.
    const { count } = await store.one(
      pool,
      `SELECT count(*)::int AS count FROM audit_log
       WHERE actor_id = $1 AND event = 'case_created' AND created_at > now() - interval '1 day'`,
      [PAGE.id],
    );
    if (count >= (limits.daily ?? 50)) throw new HttpError(429, 'daily_limit', 'The demo has reached its daily limit. Please try again tomorrow');
    const created = await cases.createCase(pool, PAGE, input);
    pipeline.start(created.id);
    res.status(201).json(created);
  });

  router.post('/public/status', lookupLimit, async (req, res) => {
    const { caseId, email } = schemas.publicStatus.parse(req.body);
    res.json(await cases.getCustomerStatus(pool, caseId, email));
  });

  router.post(
    '/public/cases/:id/photos',
    submitLimit,
    express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: photos.MAX_BYTES }),
    async (req, res) => {
      const { id } = schemas.caseParams.parse(req.params);
      const { email } = schemas.statusQuery.parse({ email: req.get('x-customer-email') });
      res.status(201).json(await photos.addPhoto(pool, PAGE, id, email, req.body));
    },
  );

  router.use(pagePolicy(config), express.static(path.join(__dirname, '../public'), { maxAge: '5m' }));
  return router;
}

module.exports = { publicRoutes };
