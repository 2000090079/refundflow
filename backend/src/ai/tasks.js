const { z } = require('zod');
const { REASONS, CONDITIONS, ACTIONS } = require('../schemas');
const { buildMessages } = require('./prompts');
const { checkDraft, fallbackReply, guidanceFor } = require('./draft-safety');

const SENTIMENTS = ['positive', 'neutral', 'negative', 'angry'];

const extractionSchema = z.strictObject({
  orderId: z.string().max(40).nullable(),
  reason: z.string().max(300).nullable(),
  itemCondition: z.enum(CONDITIONS).nullable(),
  requestedAction: z.enum(ACTIONS).nullable(),
  sentiment: z.enum(SENTIMENTS),
});
const classificationSchema = z.strictObject({ category: z.enum(REASONS) });
const draftSchema = z.strictObject({ reply: z.string().trim().min(20).max(1200) });

function parse(schema, text) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    return { problem: 'The output was not valid JSON.' };
  }
  const result = schema.safeParse(json);
  if (result.success) return { value: result.data };
  return { problem: result.error.issues.map((i) => `${i.path.join('.') || 'object'}: ${i.message}`).join('; ') };
}

// Asks once and, if the output is invalid, once more with the reason.
async function askForJson(model, { prompt, values, name, schema, maxTokens, check = () => null }) {
  const { version, messages } = buildMessages(prompt, values);
  const jsonSchema = z.toJSONSchema(schema);
  const started = Date.now();
  const run = { promptVersion: version, model: model.model, attempts: 0, inputTokens: 0, outputTokens: 0 };
  let conversation = messages;
  let problem;

  while (run.attempts < 2) {
    run.attempts += 1;
    const reply = await model.chat({ messages: conversation, name, schema: jsonSchema, maxTokens }).catch((err) => ({ error: err }));
    if (reply.error) return { ...run, status: 'failed', problem: reply.error.code ?? 'model_error', latencyMs: Date.now() - started };
    run.inputTokens += reply.inputTokens;
    run.outputTokens += reply.outputTokens;

    const parsed = parse(schema, reply.text);
    problem = parsed.problem ?? check(parsed.value);
    if (!problem) return { ...run, status: 'ok', output: parsed.value, latencyMs: Date.now() - started };
    conversation = [
      ...messages,
      { role: 'assistant', content: reply.text || '{}' },
      { role: 'user', content: `That output was rejected: ${problem} Return a corrected JSON object only.` },
    ];
  }
  return { ...run, status: 'failed', problem: `invalid_output: ${problem}`, latencyMs: Date.now() - started };
}

const squash = (text) => text.toLowerCase().replace(/\s+/g, ' ').trim();

const CONDITION_WORDS = {
  unopened: /unopened|sealed|not opened|never opened|haven'?t opened/i,
  opened: /\bopened\b/i,
  used: /\b(used|worn|wore|using)\b/i,
  damaged: /damag|broke|crack|fault|defect|not working|stopped working|doesn'?t work|torn|shatter/i,
};

// The model's own confidence is unreliable, so confidence comes from checks:
// is the value backed by the text, and was the first answer valid?
function rate(supported, attempts) {
  if (attempts > 1) return 'low';
  return supported ? 'high' : 'medium';
}

async function extract(model, message) {
  const run = await askForJson(model, {
    prompt: 'extract', values: { message }, name: 'extraction', schema: extractionSchema, maxTokens: 250,
  });
  if (run.status !== 'ok') return run;

  const { output, attempts } = run;
  // An order ID counts only if the customer really wrote it.
  const written = message.toUpperCase().match(/\bRF-\d{4}\b/g) ?? [];
  const claimed = output.orderId?.trim().toUpperCase() ?? null;
  const distinct = new Set(written);
  const orderId = written.includes(claimed) ? claimed : null;
  // "unopened" helps the customer's case, so it also needs the customer's own words.
  const itemCondition = output.itemCondition === 'unopened' && !CONDITION_WORDS.unopened.test(message)
    ? null
    : output.itemCondition;

  return {
    ...run,
    output: { ...output, orderId, itemCondition },
    confidence: {
      orderId: orderId && rate(distinct.size === 1, attempts),
      reason: output.reason && rate(squash(message).includes(squash(output.reason)), attempts),
      itemCondition: itemCondition && rate(CONDITION_WORDS[itemCondition].test(message), attempts),
      requestedAction: output.requestedAction && rate(message.toLowerCase().includes(output.requestedAction), attempts),
    },
  };
}

const CATEGORY_WORDS = {
  damaged: CONDITION_WORDS.damaged,
  wrong_item: /wrong|different|instead of|not what i ordered/i,
  late_delivery: /\b(late|delay\w*)\b/i,
  changed_mind: /changed my mind|no longer|don'?t (want|need|like)|didn'?t like/i,
};

async function classify(model, message) {
  const run = await askForJson(model, {
    prompt: 'classify', values: { message }, name: 'classification', schema: classificationSchema, maxTokens: 40,
  });
  if (run.status !== 'ok') return run;
  const { category } = run.output;
  return { ...run, confidence: { category: rate(CATEGORY_WORDS[category]?.test(message) ?? false, run.attempts) } };
}

// Puts the greeting and the signature on their own lines.
const layOut = (reply) =>
  reply.trim().replace(/^(Hi [^,\n]{1,40},)\s*/, '$1\n\n').replace(/\s*RefundFlow Support\.?$/, '\n\nRefundFlow Support');

// The customer's message is deliberately not passed in.
async function draft(model, { policy, order, reason }) {
  const facts = {
    outcome: policy.outcome,
    firstName: order?.customerName.split(' ')[0] ?? 'there',
    itemName: order?.itemName ?? 'your order',
    amountInr: order?.amountInr ?? null,
    missingFields: policy.missingFields,
    ruleId: policy.decidingRule?.id ?? null,
    reason,
  };
  const { decision, guidance } = guidanceFor(facts);
  const run = await askForJson(model, {
    prompt: 'draft',
    values: { firstName: facts.firstName, itemName: facts.itemName, decision, guidance },
    name: 'draft',
    schema: draftSchema,
    maxTokens: 400,
    check: ({ reply }) => checkDraft(reply, facts),
  });
  if (run.status === 'ok') return { ...run, output: { reply: layOut(run.output.reply) } };
  // Unsafe or missing drafts are replaced with fixed text.
  return { ...run, status: 'fallback', output: { reply: fallbackReply(facts) } };
}

module.exports = { extract, classify, draft };
