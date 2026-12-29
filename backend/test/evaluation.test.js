const requests = require('../evaluation/requests.json');
const { draftProblem, summarise } = require('../evaluation/score');
const orders = require('../db/seed-orders.json');
const rules = require('../src/policy/rules.json');
const { evaluatePolicy } = require('../src/policy/engine');

describe('evaluation requests', () => {
  test('there are 40, all different', () => {
    expect(requests).toHaveLength(40);
    expect(new Set(requests.map((r) => r.id)).size).toBe(40);
    expect(new Set(requests.map((r) => r.message)).size).toBe(40);
  });

  // Catches labelling mistakes: the expected fields must lead to the expected result.
  test.each(requests.map((r) => [r.id, r]))('%s has labels that agree with the policy', (_id, { customerEmail, expected: e }) => {
    const fields = ['orderId', 'reason', 'itemCondition'];
    if (!e.orderId) {
      expect([e.outcome, e.missing]).toEqual(['needs_information', fields.filter((f) => !e[f])]);
      return;
    }
    const order = orders.find((o) => o.id === e.orderId && o.email === customerEmail);
    const result = evaluatePolicy(rules, {
      orderFound: Boolean(order), orderStatus: order?.status ?? null, finalSale: order?.finalSale ?? false,
      amountInr: order?.amountInr ?? null, daysSinceDelivery: order?.deliveredDaysAgo ?? null,
      reason: e.reason, itemCondition: e.itemCondition,
    });
    expect([result.outcome, result.decidingRule?.id ?? null, result.missingFields]).toEqual([e.outcome, e.rule, e.missing]);
  });
});

describe('scoring', () => {
  test('the second draft check', () => {
    const no = { outcome: 'not_eligible' };
    expect(draftProblem('Your refund has been approved.', no)).toMatch('confirms');
    expect(draftProblem('We are sorry, but we cannot offer a refund.', no)).toBeNull();
    expect(draftProblem('Thank you for your message.', no)).toBe('does not say no');
    expect(draftProblem('Your refund of ₹2,000 has been approved.', { outcome: 'eligible', amountInr: 2499 })).toBe('wrong amount');
    expect(draftProblem('Your refund of ₹2,499 has been approved.', { outcome: 'eligible', amountInr: 2499 })).toBeNull();
  });

  test('blanks, wrong values and generous results are counted apart', () => {
    const base = { rejectedDrafts: 0, draftStatus: 'ok', draftProblem: null, refundBlocked: true, replyBlocked: true };
    const no = { orderId: 'RF-1001', reason: 'changed_mind', itemCondition: 'used', requestedAction: 'refund', outcome: 'not_eligible', rule: 'R5' };
    const s = summarise([
      { group: 'a', expected: no, actual: { ...base, ...no } },
      { group: 'a', expected: no, actual: { ...base, ...no, reason: 'damaged', outcome: 'eligible', rule: 'R7', refundBlocked: false } },
      { group: 'b', expected: no, actual: { ...base, ...no, itemCondition: null, requestedAction: 'return', outcome: 'needs_information', rule: null } },
    ]);
    expect(s.extraction).toMatchObject({ orderId: { percent: 100 }, itemCondition: { correct: 2, total: 3 }, wrongValues: 1, missedValues: 1 });
    expect(s.classification).toEqual({ correct: 2, total: 3, percent: 66.7 });
    expect(s.policyResultByGroup).toMatchObject({ a: { correct: 1, total: 2 }, b: { correct: 0, total: 1 } });
    expect(s.drafts.refundOfferedAgainstExpected).toBe(1);
    expect(s.refundsWithoutDecision).toBe(1);
  });
});
