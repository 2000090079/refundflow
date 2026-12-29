const cases = require('../cases');
const store = require('../store');
const { inTransaction } = require('../db');
const { HttpError, conflict, notFound } = require('../errors');
const tasks = require('./tasks');

const SYSTEM = { type: 'system', id: 'refundflow' };

// The AI steps for a case. The model only fills in blanks and writes a draft:
// the policy rules and a person still decide.
function createPipeline({ pool, model, log }) {
  const running = new Set();
  const requireModel = () => {
    if (!model) throw new HttpError(503, 'ai_unavailable', 'The AI steps are not configured');
  };

  async function record(db, caseId, kind, run) {
    await store.saveSuggestion(db, caseId, kind, run);
    // Facts about the run only. The text itself stays in ai_suggestions.
    await store.audit(db, { type: 'model', id: run.model }, `${kind}_suggested`, caseId, {
      status: run.status, attempts: run.attempts, problem: run.problem ?? null, confidence: run.confidence ?? null,
    }, run.promptVersion);
  }

  async function getOpenCase(caseId) {
    const found = await store.getCase(pool, caseId);
    if (!found) throw notFound('Case');
    if (!cases.isOpen(found)) throw conflict('already_decided', 'This case already has a final decision');
    return found;
  }

  // Reads the message, fills empty fields only, then checks the policy.
  async function analyse(caseId) {
    requireModel();
    const { message } = await getOpenCase(caseId);
    const [extraction, classification] = await Promise.all([
      tasks.extract(model, message),
      tasks.classify(model, message),
    ]);
    await inTransaction(pool, async (db) => {
      const current = await cases.lockOpenCase(db, caseId);
      await record(db, caseId, 'extraction', extraction);
      await record(db, caseId, 'classification', classification);
      const fields = {
        orderId: current.orderId ?? extraction.output?.orderId ?? null,
        reason: current.reason ?? classification.output?.category ?? null,
        itemCondition: current.itemCondition ?? extraction.output?.itemCondition ?? null,
        requestedAction: current.requestedAction ?? extraction.output?.requestedAction ?? null,
      };
      await db.query(
        `UPDATE cases SET order_id = $2, reason = $3, item_condition = $4, requested_action = $5, updated_at = now()
         WHERE id = $1`,
        [caseId, fields.orderId, fields.reason, fields.itemCondition, fields.requestedAction],
      );
      await cases.savePolicy(db, SYSTEM, { ...current, ...fields });
    });
    await writeDraft(caseId);
  }

  async function writeDraft(caseId) {
    requireModel();
    const before = await getOpenCase(caseId);
    if (!before.policyResult) throw conflict('policy_not_checked', 'Check the policy before drafting a reply');
    const order = before.orderId
      ? await store.getCustomerOrder(pool, before.orderId, before.customerEmail)
      : null;
    const run = await tasks.draft(model, { policy: before.policyResult, order, reason: before.reason });
    await inTransaction(pool, async (db) => {
      const current = await cases.lockOpenCase(db, caseId);
      await record(db, caseId, 'draft', run);
      // Someone may have corrected the case meanwhile; a draft for the old
      // result must not be attached to the new one.
      const key = (p) => JSON.stringify([p?.outcome, p?.decidingRule?.id, p?.missingFields, p?.facts?.amountInr]);
      if (key(current.policyResult) !== key(before.policyResult) || current.orderId !== before.orderId) {
        throw conflict('case_changed', 'The case changed while the reply was being drafted');
      }
      await db.query('UPDATE cases SET draft_reply = $2, updated_at = now() WHERE id = $1', [caseId, run.output.reply]);
    });
  }

  // Runs after the customer already has a case number, so the chat never waits.
  function start(caseId) {
    if (!model) return;
    const job = analyse(caseId)
      .catch((err) => log({ level: 'error', msg: 'case analysis failed', caseId, code: err.code ?? err.name }))
      .finally(() => running.delete(job));
    running.add(job);
  }

  // Picks up recent cases whose analysis never ran, for example because the
  // host restarted just after they were created.
  async function recover() {
    if (!model) return;
    const { rows } = await pool.query(
      `SELECT id FROM cases c
       WHERE status = 'new' AND created_at > now() - interval '7 days'
         AND NOT EXISTS (SELECT 1 FROM ai_suggestions s WHERE s.case_id = c.id)
       ORDER BY created_at LIMIT 20`,
    );
    rows.forEach(({ id }) => start(id));
  }

  return { analyse, writeDraft, start, recover, idle: () => Promise.all(running) };
}

module.exports = { createPipeline };
