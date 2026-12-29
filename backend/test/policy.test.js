const fs = require('node:fs');
const path = require('node:path');
const rules = require('../src/policy/rules.json');
const { buildFacts, evaluatePolicy } = require('../src/policy/engine');

const reportedAt = new Date('2026-06-30T06:00:00Z');
const delivered = (days) => new Date(Date.parse('2026-06-30') - days * 86_400_000).toISOString().slice(0, 10);

function check({ days = 5, reason = 'damaged', itemCondition = 'damaged', ...order } = {}) {
  return evaluatePolicy(rules, buildFacts({
    order: { status: 'delivered', finalSale: false, amountInr: 1000, deliveredAt: delivered(days), ...order },
    reason, itemCondition, reportedAt,
  }));
}

describe('policy rules', () => {
  test.each([
    ['shipped order', { status: 'shipped', deliveredAt: null }, 'not_eligible', 'R1'],
    ['already refunded', { status: 'refunded' }, 'not_eligible', 'R1'],
    ['final sale, changed mind', { finalSale: true, reason: 'changed_mind', itemCondition: 'unopened' }, 'not_eligible', 'R2'],
    ['final sale, other reason', { finalSale: true, reason: 'other' }, 'not_eligible', 'R2'],
    ['final sale, damaged', { finalSale: true }, 'eligible', 'R7'],
    ['final sale, wrong item', { finalSale: true, reason: 'wrong_item' }, 'eligible', 'R7'],
    ['damaged on day 30', { days: 30 }, 'eligible', 'R7'],
    ['damaged on day 31', { days: 31 }, 'not_eligible', 'R3'],
    ['wrong item on day 31', { days: 31, reason: 'wrong_item' }, 'not_eligible', 'R3'],
    ['late delivery on day 14', { days: 14, reason: 'late_delivery' }, 'eligible', 'R7'],
    ['late delivery on day 15', { days: 15, reason: 'late_delivery' }, 'not_eligible', 'R4'],
    ['other on day 15', { days: 15, reason: 'other' }, 'not_eligible', 'R4'],
    ['changed mind, unopened', { reason: 'changed_mind', itemCondition: 'unopened' }, 'eligible', 'R7'],
    ['changed mind, opened', { reason: 'changed_mind', itemCondition: 'opened' }, 'not_eligible', 'R5'],
    ['changed mind, used', { reason: 'changed_mind', itemCondition: 'used' }, 'not_eligible', 'R5'],
    ['changed mind, damaged', { reason: 'changed_mind', itemCondition: 'damaged' }, 'not_eligible', 'R5'],
    ['exactly 5,000', { amountInr: 5000 }, 'eligible', 'R7'],
    ['just over 5,000', { amountInr: 5001 }, 'eligible', 'R6'],
  ])('%s', (_name, input, outcome, rule) => {
    const result = check(input);
    expect([result.outcome, result.decidingRule.id]).toEqual([outcome, rule]);
  });

  test('an unknown order is refused under R1', () => {
    const result = evaluatePolicy(rules, buildFacts({ order: null, reason: 'damaged', itemCondition: 'damaged', reportedAt }));
    expect(result).toMatchObject({ outcome: 'not_eligible', decidingRule: { id: 'R1' } });
  });

  test('missing facts are reported, not guessed', () => {
    expect(check({ reason: null, itemCondition: null })).toMatchObject({
      outcome: 'needs_information', decidingRule: null, missingFields: ['reason', 'itemCondition'],
    });
  });

  test('a manager is required over 5,000 even when the request is refused', () => {
    expect(check({ amountInr: 5001, days: 60 })).toMatchObject({ outcome: 'not_eligible', requiredApprover: 'manager' });
    expect(check({ amountInr: 5000, days: 60 })).toMatchObject({ outcome: 'not_eligible', requiredApprover: 'agent' });
  });

  test('days are counted in India, not UTC', () => {
    // 19:00 UTC on the 30th is already 1 July in India.
    const facts = buildFacts({ order: { deliveredAt: '2026-06-30' }, reportedAt: new Date('2026-06-30T19:00:00Z') });
    expect(facts.daysSinceDelivery).toBe(1);
  });

  test('an unknown operator is an error, not a pass', () => {
    const broken = [{ conditions: { all: [{ fact: 'reason', op: 'like', value: 'x' }] } }];
    expect(() => evaluatePolicy(broken, {})).toThrow('Unknown policy operator');
  });

  test('policy.md and rules.json say the same thing', () => {
    const doc = fs.readFileSync(path.join(__dirname, '../../policy.md'), 'utf8');
    const written = [...doc.matchAll(/^\| (R\d+) \| (.+) \|$/gm)].map(([, id, text]) => ({ id, text }));
    expect(written).toEqual(rules.map(({ id, text }) => ({ id, text })));
  });
});
