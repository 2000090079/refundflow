const path = require('node:path');
const { z } = require('zod');

require('dotenv').config({ path: path.join(__dirname, '../../.env'), quiet: true });

const secret = z.string().min(32, 'must be at least 32 characters (openssl rand -hex 32)');

const schema = z
  .object({
    PORT: z.coerce.number().int().default(3000),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, error: 'must start with postgresql://' }),
    PUBLIC_BASE_URL: z.url().default('http://localhost:3000'),
    ORCHESTRATOR_API_KEY: secret,
    ASSISTANT_API_KEY: secret,
    SESSION_SECRET: secret,
    // Number of proxies in front of the app, so rate limits see the real client.
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  })
  .refine((c) => new Set([c.ORCHESTRATOR_API_KEY, c.ASSISTANT_API_KEY, c.SESSION_SECRET]).size === 3, {
    message: 'ORCHESTRATOR_API_KEY, ASSISTANT_API_KEY and SESSION_SECRET must all differ',
  });

function loadConfig(env = process.env) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    // Names and reasons only, never the values.
    const problems = parsed.error.issues.map((i) => `${i.path.join('.') || 'config'}: ${i.message}`);
    throw new Error(`Invalid configuration:\n  ${problems.join('\n  ')}`);
  }
  return parsed.data;
}

module.exports = { loadConfig };
