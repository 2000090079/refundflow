const store = require('./store');
const { inTransaction } = require('./db');
const { buildFacts, evaluatePolicy } = require('./policy/engine');
const { HttpError, conflict, forbidden, notFound } = require('./errors');

const EDITABLE = { orderId: 'order_id', reason: 'reason', itemCondition: 'item_condition', requestedAction: 'requested_action' };
const isOpen = (c) => !['decided', 'closed'].includes(c.status);

// Maps the policy result to a suggested action. No model is involved.
function recommend(policy) {
  if (!policy) return null;
  if (policy.outcome === 'needs_information') return 'ask_customer';
  if (policy.outcome === 'not_eligible') return 'reject';
  return policy.requiredApprover === 'manager' ? 'escalate' : 'approve';
}

async function lockOpenCase(db, id) {
  const found = await store.lockCase(db, id);
  if (!found) throw notFound('Case');
  if (!isOpen(found)) throw conflict('already_decided', 'This case already has a final decision');
  return found;
}

async function runPolicy(db, caseRow) {
  const order = caseRow.orderId
    ? await store.getCustomerOrder(db, caseRow.orderId, caseRow.customerEmail)
    : null;
  // No order ID is missing information, not a failed order check.
  if (!caseRow.orderId) {
    const facts = buildFacts({ order: null, ...caseRow, reportedAt: caseRow.createdAt });
    return {
      outcome: 'needs_information',
      decidingRule: null,
      requiredApprover: 'agent',
      missingFields: ['orderId', 'reason', 'itemCondition'].filter((f) => caseRow[f] == null),
      facts,
    };
  }
  return evaluatePolicy(await store.getRules(db), buildFacts({ order, ...caseRow, reportedAt: caseRow.createdAt }));
}

async function savePolicy(db, actor, caseRow) {
  const policy = await runPolicy(db, caseRow);
  let { status } = caseRow;
  if (status !== 'escalated') status = policy.outcome === 'needs_information' ? 'new' : 'awaiting_approval';
  await db.query('UPDATE cases SET policy_result = $2, status = $3, updated_at = now() WHERE id = $1', [
    caseRow.id, policy, status,
  ]);
  await store.audit(db, actor, 'policy_checked', caseRow.id, {
    outcome: policy.outcome,
    rule: policy.decidingRule?.id ?? null,
    requiredApprover: policy.requiredApprover,
    missingFields: policy.missingFields,
  });
  return policy;
}

// Adds the order ID so the caller can look the order up, but only when the
// order belongs to this customer.
const checkCasePolicy = (pool, actor, caseId) =>
  inTransaction(pool, async (db) => {
    const found = await lockOpenCase(db, caseId);
    const policy = await savePolicy(db, actor, found);
    return { ...policy, orderId: policy.facts.orderFound ? found.orderId : null };
  });

// Each case uses model tokens from a shared free allowance, so customers using
// the form and the chat count towards the same limit.
async function checkDailyLimit(pool, limit = 50) {
  const { count } = await store.one(
    pool,
    `SELECT count(*)::int AS count FROM audit_log
     WHERE actor_type = 'assistant' AND event = 'case_created' AND created_at > now() - interval '1 day'`,
  );
  if (count >= limit) throw new HttpError(429, 'daily_limit', 'The demo has reached its daily limit. Please try again tomorrow');
}

const createCase = (pool, actor, input) =>
  inTransaction(pool, async (db) => {
    const created = await store.one(
      db,
      `INSERT INTO cases (customer_email, customer_message, order_id, reason, item_condition, requested_action)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, status, created_at AS "createdAt"`,
      [
        input.customerEmail, input.message, input.orderId ?? null, input.reason ?? null,
        input.itemCondition ?? null, input.requestedAction ?? null,
      ],
    );
    await store.audit(db, actor, 'case_created', created.id, {
      messageLength: input.message.length,
    });
    return created;
  });

async function getCaseDetail(db, id) {
  const found = await store.getCase(db, id);
  if (!found) throw notFound('Case');
  // One query at a time, so this also works on a single transaction client.
  const order = found.orderId ? await store.getCustomerOrder(db, found.orderId, found.customerEmail) : null;
  return {
    ...found,
    recommendation: recommend(found.policyResult),
    order,
    photos: await store.getPhotoList(db, id),
    escalation: await store.getEscalation(db, id),
    decision: await store.getDecision(db, id),
    refund: await store.getRefund(db, id),
    notification: await store.getNotification(db, id),
    aiSuggestions: await store.getSuggestions(db, id),
    auditTrail: await store.getAuditTrail(db, id),
  };
}

async function listCases(db, { status, limit, offset }) {
  // Open cases oldest first, so nobody waits longest unseen; closed ones newest first.
  const { rows } = await db.query(
    `SELECT c.id, c.order_id AS "orderId", c.reason, c.status, c.policy_result AS "policyResult",
            c.created_at AS "createdAt", c.question IS NOT NULL AS "waitingForCustomer",
            o.item_name AS "itemName", o.amount_inr AS "amountInr"
     FROM cases c LEFT JOIN orders o ON o.id = c.order_id AND lower(o.customer_email) = lower(c.customer_email)
     WHERE $1::text IS NULL OR c.status = $1
     ORDER BY c.closed_at DESC NULLS FIRST, c.created_at, c.id LIMIT $2 OFFSET $3`,
    [status ?? null, limit, offset],
  );
  const { counts } = await store.one(
    db, "SELECT coalesce(jsonb_object_agg(status, n), '{}') AS counts FROM (SELECT status, count(*) AS n FROM cases GROUP BY status) s",
  );
  return {
    total: status ? counts[status] ?? 0 : Object.values(counts).reduce((sum, n) => sum + n, 0),
    counts,
    cases: rows.map(({ policyResult, ...c }) => ({
      ...c,
      policyOutcome: policyResult?.outcome ?? null,
      requiredApprover: policyResult?.requiredApprover ?? null,
      recommendation: recommend(policyResult),
    })),
  };
}

async function getCustomerStatus(db, id, email) {
  const found = await store.getCase(db, id);
  // Same answer for a wrong ID and a wrong email, so neither can be probed.
  if (!found || found.customerEmail !== email) throw notFound('Case');
  const labels = {
    new: 'received', awaiting_approval: 'under_review', escalated: 'under_review', decided: 'under_review', closed: 'closed',
  };
  const notification = await store.getNotification(db, id);
  const question = isOpen(found) ? found.question : null;
  return {
    id, status: labels[found.status], reply: notification?.message ?? question, needsReply: question !== null, createdAt: found.createdAt,
  };
}

const askCustomer = (pool, actor, id, { message }) =>
  inTransaction(pool, async (db) => {
    const { policyResult } = await lockOpenCase(db, id);
    if (policyResult?.outcome !== 'needs_information') throw conflict('nothing_missing', 'This case has everything the policy check needs');
    await db.query('UPDATE cases SET question = $2, question_at = now(), updated_at = now() WHERE id = $1', [id, message]);
    await store.audit(db, actor, 'customer_asked', id, { messageLength: message.length });
    return getCaseDetail(db, id);
  });

// Only while a question is waiting, so a case cannot be added to endlessly.
const addDetails = (pool, actor, id, { email, message }) =>
  inTransaction(pool, async (db) => {
    const found = await store.lockCase(db, id);
    if (!found || found.customerEmail !== email) throw notFound('Case');
    if (!isOpen(found) || !found.question) throw conflict('no_question', 'We are not waiting for details on this case');
    await db.query(
      `UPDATE cases SET customer_message = customer_message || E'\\n\\nAdded later: ' || $2,
              question = NULL, question_at = NULL, draft_reply = NULL, updated_at = now() WHERE id = $1`,
      [id, message],
    );
    await store.audit(db, actor, 'details_added', id, { messageLength: message.length });
    return { id };
  });

const updateCase = (pool, actor, id, { decision, ...edits }) =>
  inTransaction(pool, async (db) => {
    let current = await lockOpenCase(db, id);
    const changed = Object.keys(edits).filter((field) => edits[field] !== current[field]);

    if (changed.length) {
      const assignments = changed.map((field, i) => `${EDITABLE[field]} = $${i + 2}`).join(', ');
      await db.query(`UPDATE cases SET ${assignments} WHERE id = $1`, [id, ...changed.map((f) => edits[f])]);
      await store.audit(db, actor, 'fields_edited', id, {
        changes: Object.fromEntries(changed.map((f) => [f, { from: current[f], to: edits[f] }])),
      });
      current = { ...current, ...edits };
      // The old draft was written for the old facts.
      if (current.draftReply && !decision) {
        await db.query('UPDATE cases SET draft_reply = NULL WHERE id = $1', [id]);
      }
    }

    if (changed.length || decision) {
      const policy = await savePolicy(db, actor, current);
      if (decision) await decide(db, actor, current, policy, decision);
    }
    return getCaseDetail(db, id);
  });

async function decide(db, actor, caseRow, policy, { action, reply, note, handlingSeconds }) {
  const needsManager = policy.requiredApprover === 'manager' || caseRow.status === 'escalated';
  if (needsManager && actor.role !== 'manager') throw forbidden('A manager must decide this case');
  if (action === 'approve' && policy.outcome !== 'eligible') {
    throw conflict('policy_not_met', 'The policy check does not allow a refund for this case');
  }
  // The draft was written for the policy result, so it cannot also explain a rejection the rules did not call for.
  if (action === 'reject' && policy.outcome !== 'not_eligible' && reply === caseRow.draftReply?.trim()) {
    throw conflict('reply_does_not_fit', 'Change the reply first: the draft does not tell the customer the request was declined');
  }
  const replyEdited = caseRow.draftReply == null ? null : reply !== caseRow.draftReply.trim();
  await db.query(
    `INSERT INTO decisions (case_id, staff_id, action, reply, reply_edited, note, policy_result, handling_seconds)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [caseRow.id, actor.staffId, action, reply, replyEdited, note ?? null, policy, handlingSeconds ?? null],
  );
  await db.query("UPDATE cases SET status = 'decided', question = NULL, question_at = NULL, updated_at = now() WHERE id = $1", [caseRow.id]);
  await store.audit(db, actor, 'decision_recorded', caseRow.id, {
    action, role: actor.role, rule: policy.decidingRule?.id ?? null, replyEdited,
  });
}

// The three actions below return the existing record on a retry, so a caller
// that repeats a request after a timeout cannot refund or notify twice.
const escalate = (pool, actor, { caseId, reason }) =>
  inTransaction(pool, async (db) => {
    await lockOpenCase(db, caseId);
    const existing = await store.getEscalation(db, caseId);
    if (existing) return { created: false, record: existing };
    await db.query('INSERT INTO escalations (case_id, reason) VALUES ($1, $2)', [caseId, reason]);
    await db.query("UPDATE cases SET status = 'escalated', updated_at = now() WHERE id = $1", [caseId]);
    await store.audit(db, actor, 'case_escalated', caseId);
    return { created: true, record: await store.getEscalation(db, caseId) };
  });

async function requireDecision(db, caseId) {
  const found = await store.lockCase(db, caseId);
  if (!found) throw notFound('Case');
  const decision = await store.getDecision(db, caseId);
  if (!decision) throw conflict('human_decision_required', 'A person must decide this case first');
  return { found, decision };
}

const createRefund = (pool, actor, { caseId }) =>
  inTransaction(pool, async (db) => {
    const { found, decision } = await requireDecision(db, caseId);
    if (decision.action !== 'approve') throw conflict('not_approved', 'This refund was rejected');
    const existing = await store.getRefund(db, caseId);
    if (existing) return { created: false, record: existing };

    const order = await store.lockOrder(db, found.orderId);
    if (order.status !== 'delivered') throw conflict('already_refunded', 'This order has already been refunded');
    await db.query('INSERT INTO refunds (case_id, order_id, amount_inr) VALUES ($1, $2, $3)', [
      caseId, order.id, order.amountInr,
    ]);
    await db.query("UPDATE orders SET status = 'refunded' WHERE id = $1", [order.id]);
    await store.audit(db, actor, 'refund_created', caseId, { orderId: order.id, amountInr: order.amountInr });
    return { created: true, record: await store.getRefund(db, caseId) };
  });

const notifyCustomer = (pool, actor, { caseId }) =>
  inTransaction(pool, async (db) => {
    const { decision } = await requireDecision(db, caseId);
    const existing = await store.getNotification(db, caseId);
    if (existing) return { created: false, record: existing };
    if (decision.action === 'approve' && !(await store.getRefund(db, caseId))) {
      throw conflict('refund_not_created', 'Create the approved refund before telling the customer');
    }
    // Always the reply the person approved; callers cannot supply their own text.
    await db.query('INSERT INTO notifications (case_id, message) VALUES ($1, $2)', [caseId, decision.reply]);
    await db.query("UPDATE cases SET status = 'closed', closed_at = now(), updated_at = now() WHERE id = $1", [caseId]);
    await store.audit(db, actor, 'customer_notified', caseId, { action: decision.action });
    return { created: true, record: await store.getNotification(db, caseId) };
  });

module.exports = {
  checkDailyLimit,
  isOpen, savePolicy, lockOpenCase,
  checkCasePolicy, createCase, getCaseDetail, listCases, getCustomerStatus,
  updateCase, askCustomer, addDetails, escalate, createRefund, notifyCustomer,
};
