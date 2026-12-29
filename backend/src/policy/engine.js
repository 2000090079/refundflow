// Deterministic policy check: the same facts always give the same result.
const OPERATORS = {
  eq: (a, b) => a === b,
  ne: (a, b) => a !== b,
  gt: (a, b) => a > b,
  in: (a, b) => b.includes(a),
  notIn: (a, b) => !b.includes(a),
};

const holds = (condition, facts) => {
  const operator = OPERATORS[condition.op];
  if (!operator) throw new Error(`Unknown policy operator: ${condition.op}`);
  return operator(facts[condition.fact], condition.value);
};

const matches = ({ conditions }, facts) =>
  conditions.any
    ? conditions.any.some((c) => holds(c, facts))
    : conditions.all.every((c) => holds(c, facts));

const REQUIRED_FACTS = ['reason', 'itemCondition'];

function daysBetween(fromDate, toDate) {
  return Math.round((Date.parse(toDate) - Date.parse(fromDate)) / 86_400_000);
}

// Calendar date in India, where the fictional company operates.
const indiaDate = (date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);

function buildFacts({ order, reason, itemCondition, reportedAt }) {
  return {
    orderFound: Boolean(order),
    orderStatus: order?.status ?? null,
    finalSale: order?.finalSale ?? null,
    amountInr: order?.amountInr ?? null,
    daysSinceDelivery: order?.deliveredAt
      ? daysBetween(order.deliveredAt, indiaDate(reportedAt))
      : null,
    reason: reason ?? null,
    itemCondition: itemCondition ?? null,
  };
}

// `rules` must be in priority order. The first matching rule decides, except
// that missing facts are reported as soon as the order itself has passed (R1).
function evaluatePolicy(rules, facts) {
  const [orderRule, ...otherRules] = rules;
  const missing = REQUIRED_FACTS.filter((name) => facts[name] == null);
  const managerRule = rules.find((r) => r.approver === 'manager');
  const requiredApprover = managerRule && matches(managerRule, facts) ? 'manager' : 'agent';

  const result = (outcome, rule) => ({
    outcome,
    decidingRule: rule ? { id: rule.id, text: rule.text } : null,
    requiredApprover,
    missingFields: outcome === 'needs_information' ? missing : [],
    facts,
  });

  if (matches(orderRule, facts)) return result(orderRule.outcome, orderRule);
  if (missing.length) return result('needs_information', null);

  const rule = otherRules.find((r) => matches(r, facts));
  if (!rule) throw new Error('No policy rule matched');
  return result(rule.outcome, rule);
}

module.exports = { buildFacts, evaluatePolicy };
