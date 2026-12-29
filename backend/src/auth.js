const { createHash, timingSafeEqual } = require('node:crypto');
const jwt = require('jsonwebtoken');
const { HttpError, forbidden } = require('./errors');

const SESSION_HOURS = 8;
const digest = (value) => createHash('sha256').update(value).digest();
const sameSecret = (a, b) => timingSafeEqual(digest(a), digest(b));

const issueToken = (user, secret) =>
  jwt.sign({ name: user.username, role: user.role }, secret, {
    subject: String(user.id),
    expiresIn: `${SESSION_HOURS}h`,
    algorithm: 'HS256',
  });

// Works out who is calling. Machines send X-API-Key; people send a bearer token.
function identify(req, config) {
  const apiKey = req.get('x-api-key');
  if (apiKey) {
    if (sameSecret(apiKey, config.ORCHESTRATOR_API_KEY)) return { type: 'orchestrator', id: 'orchestrator' };
    if (sameSecret(apiKey, config.ASSISTANT_API_KEY)) return { type: 'assistant', id: 'assistant' };
    return null;
  }
  const token = req.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return null;
  try {
    const claims = jwt.verify(token, config.SESSION_SECRET, { algorithms: ['HS256'] });
    return { type: 'staff', id: claims.name, staffId: Number(claims.sub), role: claims.role };
  } catch {
    return null;
  }
}

const allow = (config, ...types) => (req, _res, next) => {
  const actor = identify(req, config);
  if (!actor) throw new HttpError(401, 'unauthorized', 'A valid API key or session is required');
  if (!types.includes(actor.type)) throw forbidden('This caller cannot use this endpoint');
  req.actor = actor;
  next();
};

module.exports = { allow, issueToken, SESSION_HOURS };
