// Numbers for the dashboard's metrics page, all counted from stored records.
const store = require('./store');

const FIELDS = [
  ['orderId', 'extraction', 'orderId'],
  ['itemCondition', 'extraction', 'itemCondition'],
  ['requestedAction', 'extraction', 'requestedAction'],
  ['reason', 'classification', 'category'],
];

// What people did with the model's suggestions on one decided case. A value the
// customer gave directly was never the model's, so it is not counted.
function countFields(row, totals) {
  for (const [field, kind, key] of FIELDS) {
    const suggested = row.suggestions?.[kind]?.[key];
    if (suggested == null) continue;
    if (row[field] === suggested) totals.accepted += 1;
    else if (row.editedFields?.includes(field)) totals[row[field] == null ? 'rejected' : 'edited'] += 1;
  }
}

// Drafts replaced by fixed text were not written by the model, so they do not count.
function countDraft(row, totals) {
  if (row.draftStatus !== 'ok' || row.replyEdited == null) return;
  if (row.action === 'reject' && row.outcome === 'eligible') totals.rejected += 1;
  else totals[row.replyEdited ? 'edited' : 'accepted'] += 1;
}

async function getMetrics(db) {
  const totals = await store.one(
    db,
    `SELECT (SELECT count(*)::int FROM cases) AS received,
            (SELECT count(*)::int FROM escalations) AS escalations,
            (SELECT coalesce(sum(amount_inr), 0)::int FROM refunds) AS "refundedInr",
            count(*)::int AS handled,
            count(*) FILTER (WHERE d.action = 'approve')::int AS approved,
            count(*) FILTER (WHERE d.action = 'reject')::int AS rejected,
            count(d.handling_seconds)::int AS "timedCases",
            round(avg(d.handling_seconds))::int AS "averageHandlingSeconds",
            round(avg(extract(epoch FROM d.created_at - c.created_at)))::int AS "averageWaitSeconds"
     FROM decisions d JOIN cases c ON c.id = d.case_id`,
  );
  const { rows } = await db.query(
    `SELECT c.order_id AS "orderId", c.reason, c.item_condition AS "itemCondition", c.requested_action AS "requestedAction",
            d.action, d.reply_edited AS "replyEdited", d.policy_result->>'outcome' AS outcome,
            (SELECT jsonb_object_agg(kind, output) FROM (
               SELECT DISTINCT ON (kind) kind, output FROM ai_suggestions
               WHERE case_id = c.id AND kind <> 'draft' AND status = 'ok' ORDER BY kind, id DESC) latest) AS suggestions,
            (SELECT status FROM ai_suggestions WHERE case_id = c.id AND kind = 'draft' ORDER BY id DESC LIMIT 1) AS "draftStatus",
            (SELECT array_agg(DISTINCT field) FROM audit_log a, jsonb_object_keys(a.details->'changes') AS field
             WHERE a.case_id = c.id AND a.event = 'fields_edited') AS "editedFields"
     FROM decisions d JOIN cases c ON c.id = d.case_id`,
  );
  const fields = { accepted: 0, edited: 0, rejected: 0 };
  const drafts = { accepted: 0, edited: 0, rejected: 0 };
  for (const row of rows) {
    countFields(row, fields);
    countDraft(row, drafts);
  }
  return { ...totals, suggestions: { fields, drafts } };
}

module.exports = { getMetrics };
