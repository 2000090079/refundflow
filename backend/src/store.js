// Database reads and writes shared by the services.
const ORDER_COLUMNS = `id, customer_name AS "customerName", item_name AS "itemName", category,
  amount_inr AS "amountInr", status, final_sale AS "finalSale",
  ordered_at AS "orderedAt", delivered_at AS "deliveredAt"`;

const CASE_COLUMNS = `id, customer_email AS "customerEmail", customer_message AS "message",
  order_id AS "orderId", reason, item_condition AS "itemCondition",
  requested_action AS "requestedAction", status,
  policy_result AS "policyResult", draft_reply AS "draftReply", question, question_at AS "questionAt",
  created_at AS "createdAt", updated_at AS "updatedAt", closed_at AS "closedAt"`;

const one = async (db, sql, params) => (await db.query(sql, params)).rows[0] ?? null;

const getOrder = (db, id) => one(db, `SELECT ${ORDER_COLUMNS} FROM orders WHERE id = $1`, [id]);

const lockOrder = (db, id) =>
  one(db, `SELECT ${ORDER_COLUMNS} FROM orders WHERE id = $1 FOR UPDATE`, [id]);

const getCustomerOrder = (db, id, email) =>
  one(db, `SELECT ${ORDER_COLUMNS} FROM orders WHERE id = $1 AND lower(customer_email) = lower($2)`, [id, email]);

const getCase = (db, id) => one(db, `SELECT ${CASE_COLUMNS} FROM cases WHERE id = $1`, [id]);

const lockCase = (db, id) =>
  one(db, `SELECT ${CASE_COLUMNS} FROM cases WHERE id = $1 FOR UPDATE`, [id]);

const getRules = async (db) =>
  (await db.query('SELECT id, text, conditions, outcome, approver FROM policy_rules ORDER BY priority')).rows;

const getDecision = (db, caseId) =>
  one(
    db,
    `SELECT d.action, d.reply, d.reply_edited AS "replyEdited", d.note, d.handling_seconds AS "handlingSeconds", d.created_at AS "createdAt",
            s.username AS "decidedBy", s.role AS "decidedByRole"
     FROM decisions d JOIN staff_users s ON s.id = d.staff_id WHERE d.case_id = $1`,
    [caseId],
  );

const getRefund = (db, caseId) =>
  one(
    db,
    `SELECT case_id AS "caseId", order_id AS "orderId", amount_inr AS "amountInr", created_at AS "createdAt"
     FROM refunds WHERE case_id = $1`,
    [caseId],
  );

const getEscalation = (db, caseId) =>
  one(db, 'SELECT case_id AS "caseId", reason, created_at AS "createdAt" FROM escalations WHERE case_id = $1', [caseId]);

const getPhotoList = async (db, caseId) =>
  (
    await db.query(
      `SELECT id, content_type AS "contentType", octet_length(data) AS bytes, created_at AS "createdAt"
       FROM case_photos WHERE case_id = $1 ORDER BY id`,
      [caseId],
    )
  ).rows;

const getNotification = (db, caseId) =>
  one(db, 'SELECT case_id AS "caseId", message, created_at AS "createdAt" FROM notifications WHERE case_id = $1', [caseId]);

// Details must never contain the customer's message text.
const audit = (db, actor, event, caseId, details = {}, promptVersion = null) =>
  db.query(
    `INSERT INTO audit_log (case_id, actor_type, actor_id, event, details, prompt_version)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [caseId, actor.type, actor.id, event, details, promptVersion],
  );

const saveSuggestion = (db, caseId, kind, run) =>
  db.query(
    `INSERT INTO ai_suggestions (case_id, kind, status, output, confidence, problem, model, prompt_version,
                                 attempts, input_tokens, output_tokens, latency_ms)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [caseId, kind, run.status, run.output ?? null, run.confidence ?? null, run.problem ?? null, run.model,
      run.promptVersion, run.attempts, run.inputTokens, run.outputTokens, run.latencyMs],
  );

// The latest suggestion of each kind, keyed by kind.
const getSuggestions = async (db, caseId) => {
  const { rows } = await db.query(
    `SELECT DISTINCT ON (kind) kind, status, output, confidence, problem, model,
            prompt_version AS "promptVersion", attempts, created_at AS "createdAt"
     FROM ai_suggestions WHERE case_id = $1 ORDER BY kind, id DESC`,
    [caseId],
  );
  return Object.fromEntries(rows.map(({ kind, ...rest }) => [kind, rest]));
};

const getAuditTrail = async (db, caseId) =>
  (
    await db.query(
      `SELECT actor_type AS "actorType", actor_id AS "actorId", event, details,
              prompt_version AS "promptVersion", created_at AS "createdAt"
       FROM audit_log WHERE case_id = $1 ORDER BY id`,
      [caseId],
    )
  ).rows;

module.exports = {
  one, getOrder, lockOrder, getCustomerOrder, getCase, lockCase, getRules,
  getDecision, getRefund, getEscalation, getPhotoList, getNotification, audit, getAuditTrail,
  saveSuggestion, getSuggestions,
};
