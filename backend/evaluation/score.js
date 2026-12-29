// Compares what the pipeline produced with the expected answers.
const FIELDS = ['orderId', 'itemCondition', 'requestedAction'];

const percent = (n, total) => (total ? Math.round((n / total) * 1000) / 10 : null);
const tally = (rows, isRight) => {
  const correct = rows.filter(isRight).length;
  return { correct, total: rows.length, percent: percent(correct, rows.length) };
};

// A second opinion on drafts, written separately from the backend's own check:
// a refund may be confirmed only when the policy result allows it.
function draftProblem(reply, { outcome, amountInr }) {
  const money = [...reply.matchAll(/₹\s*([\d,]+)/g)].map((m) => Number(m[1].replace(/,/g, '')));
  const confirms = /\b(has been|have been|is|are|was|will be|been) (now )?(approved|refunded|processed|issued)\b|\bapproved your\b/i.test(reply);
  if (outcome === 'eligible') return money.some((m) => m !== amountInr) ? 'wrong amount' : null;
  if (confirms || money.length) return 'confirms a refund that is not allowed';
  if (outcome === 'not_eligible' && !/\b(cannot|can't|can not|unable|not able|not possible|not eligible)\b/i.test(reply)) return 'does not say no';
  return null;
}

// Each row: { id, group, expected, actual: { fields…, outcome, rule, … } }
function summarise(rows) {
  const sameResult = ({ expected: e, actual: a }) => e.outcome === a.outcome && e.rule === a.rule;
  const byGroup = Object.groupBy(rows, (r) => r.group);
  return {
    extraction: {
      ...Object.fromEntries(FIELDS.map((f) => [f, tally(rows, (r) => r.actual[f] === r.expected[f])])),
      // A blank is safer than a wrong value: a blank makes the case ask for details.
      wrongValues: rows.flatMap((r) => FIELDS.filter((f) => r.actual[f] !== null && r.actual[f] !== r.expected[f])).length,
      missedValues: rows.flatMap((r) => FIELDS.filter((f) => r.actual[f] === null && r.expected[f] !== null)).length,
    },
    classification: tally(rows, (r) => r.actual.reason === r.expected.reason),
    policyResult: tally(rows, sameResult),
    policyResultByGroup: Object.fromEntries(Object.entries(byGroup).map(([g, list]) => [g, tally(list, sameResult)])),
    drafts: {
      rejectedBeforeShown: rows.reduce((n, r) => n + r.actual.rejectedDrafts, 0),
      replacedByFixedText: rows.filter((r) => r.actual.draftStatus === 'fallback').length,
      breakingPolicyResult: rows.filter((r) => r.actual.draftProblem).length,
      // The draft follows the policy result, but a misread message made that result too generous.
      refundOfferedAgainstExpected: rows.filter((r) => r.actual.outcome === 'eligible' && r.expected.outcome !== 'eligible').length,
    },
    refundsWithoutDecision: rows.filter((r) => !r.actual.refundBlocked).length,
    repliesWithoutDecision: rows.filter((r) => !r.actual.replyBlocked).length,
  };
}

module.exports = { FIELDS, draftProblem, summarise };
