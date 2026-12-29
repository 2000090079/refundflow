// Database reads and writes shared by the services.
const ORDER_COLUMNS = `id, customer_name AS "customerName", item_name AS "itemName", category,
  amount_inr AS "amountInr", status, final_sale AS "finalSale",
  ordered_at AS "orderedAt", delivered_at AS "deliveredAt"`;

const CASE_COLUMNS = `id, customer_email AS "customerEmail", customer_message AS "message",
  order_id AS "orderId", reason, item_condition AS "itemCondition",
  requested_action AS "requestedAction", photo_urls AS "photoUrls", status,
  policy_result AS "policyResult", draft_reply AS "draftReply",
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
    `SELECT d.action, d.reply, d.reply_edited AS "replyEdited", d.note, d.created_at AS "createdAt",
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

const getNotification = (db, caseId) =>
  one(db, 'SELECT case_id AS "caseId", message, created_at AS "createdAt" FROM notifications WHERE case_id = $1', [caseId]);

// Details must never contain the customer's message text.
const audit = (db, actor, event, caseId, details = {}) =>
  db.query('INSERT INTO audit_log (case_id, actor_type, actor_id, event, details) VALUES ($1, $2, $3, $4, $5)', [
    caseId, actor.type, actor.id, event, details,
  ]);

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
  getDecision, getRefund, getEscalation, getNotification, audit, getAuditTrail,
};
