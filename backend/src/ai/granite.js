const { WatsonXAI } = require('@ibm-cloud/watsonx-ai');
const { IamAuthenticator } = require('ibm-cloud-sdk-core');

const API_VERSION = '2024-10-08';
const TIMEOUT_MS = 30_000;
const RETRY_DELAYS_MS = [1_000, 3_000];

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const isTemporary = (err) => err.status === 429 || err.status >= 500 || err.code === 'ECONNABORTED';

// Runs calls one after another, at least `gapMs` apart, to stay under the
// free plan's limit of 2 requests a second.
function createQueue(gapMs) {
  let last = Promise.resolve();
  return (task) => {
    const result = last.then(task);
    last = result.catch(() => {}).then(() => wait(gapMs));
    return result;
  };
}

function createGranite(config, { service, gapMs = 550, retryDelays = RETRY_DELAYS_MS } = {}) {
  const client = service ?? WatsonXAI.newInstance({
    version: API_VERSION,
    serviceUrl: config.WATSONX_URL,
    authenticator: new IamAuthenticator({ apikey: config.WATSONX_API_KEY }),
  });
  const queued = createQueue(gapMs);

  async function call(params, retries = 0) {
    try {
      return (await client.textChat(params)).result;
    } catch (err) {
      if (isTemporary(err) && retries < retryDelays.length) {
        await wait(retryDelays[retries]);
        return call(params, retries + 1);
      }
      // SDK errors can carry the request, which holds the customer's message.
      throw Object.assign(new Error('watsonx.ai request failed'), { code: `watsonx_${err.status ?? err.code ?? 'error'}` });
    }
  }

  return {
    model: config.WATSONX_MODEL_ID,
    async chat({ messages, name, schema, maxTokens, temperature = 0 }) {
      const result = await queued(() => call({
        modelId: config.WATSONX_MODEL_ID,
        projectId: config.WATSONX_PROJECT_ID,
        messages,
        maxTokens,
        temperature,
        timeLimit: TIMEOUT_MS,
        responseFormat: { type: 'json_schema', json_schema: { name, strict: true, schema } },
      }));
      return {
        text: result.choices[0].message.content ?? '',
        inputTokens: result.usage?.prompt_tokens ?? 0,
        outputTokens: result.usage?.completion_tokens ?? 0,
      };
    },
  };
}

module.exports = { createGranite, createQueue };
