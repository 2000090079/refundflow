const { createPrivateKey } = require('node:crypto');
const path = require('node:path');
const { z } = require('zod');

require('dotenv').config({ path: path.join(__dirname, '../../.env'), quiet: true });

const secret = z.string().min(32, 'must be at least 32 characters (openssl rand -hex 32)');

// An empty line in .env counts as not set.
const optional = z.string().optional().transform((value) => value || undefined);

function isPrivateKey(value) {
  try {
    return createPrivateKey(Buffer.from(value, 'base64')).asymmetricKeyType === 'rsa';
  } catch {
    return false;
  }
}

const CHAT_SETTINGS = [
  'WXO_ORCHESTRATION_ID', 'WXO_HOST_URL', 'WXO_CRN', 'WXO_CHAT_AGENT_ID', 'WXO_CHAT_AGENT_ENV_ID', 'WXO_EMBED_PRIVATE_KEY',
];

const schema = z
  .object({
    PORT: z.coerce.number().int().default(3000),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, error: 'must start with postgresql://' }),
    PUBLIC_BASE_URL: z.url().default('http://localhost:3000'),
    ORCHESTRATOR_API_KEY: secret,
    ASSISTANT_API_KEY: secret,
    SESSION_SECRET: secret,
    // Optional: without these three the API runs with its AI steps switched off.
    WATSONX_API_KEY: optional,
    WATSONX_PROJECT_ID: optional,
    WATSONX_URL: optional.pipe(z.url({ protocol: /^https$/ }).optional()),
    WATSONX_MODEL_ID: z.string().min(1).default('ibm/granite-4-h-small'),
    // How customers reach the demo: a plain form, or the embedded Orchestrate agent.
    CUSTOMER_CHAT_MODE: z.enum(['local', 'orchestrate_chat']).default('local'),
    WXO_ORCHESTRATION_ID: optional,
    WXO_HOST_URL: optional.pipe(z.url({ protocol: /^https$/ }).optional()),
    WXO_CRN: optional,
    WXO_CHAT_AGENT_ID: optional,
    WXO_CHAT_AGENT_ENV_ID: optional,
    // The RSA private key in PEM form, base64-encoded onto one line.
    WXO_EMBED_PRIVATE_KEY: optional.refine((v) => !v || isPrivateKey(v), 'must be a base64-encoded RSA private key'),
    // Number of proxies in front of the app, so rate limits see the real client.
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  })
  .refine((c) => new Set([c.ORCHESTRATOR_API_KEY, c.ASSISTANT_API_KEY, c.SESSION_SECRET]).size === 3, {
    message: 'ORCHESTRATOR_API_KEY, ASSISTANT_API_KEY and SESSION_SECRET must all differ',
  })
  .refine((c) => [0, 2].includes([c.WATSONX_API_KEY, c.WATSONX_PROJECT_ID].filter(Boolean).length)
    && (!c.WATSONX_API_KEY || c.WATSONX_URL), {
    message: 'set WATSONX_API_KEY, WATSONX_PROJECT_ID and WATSONX_URL together, or none of them',
  })
  .refine((c) => c.CUSTOMER_CHAT_MODE === 'local' || CHAT_SETTINGS.every((name) => c[name]), {
    message: `CUSTOMER_CHAT_MODE=orchestrate_chat needs ${CHAT_SETTINGS.join(', ')}`,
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
