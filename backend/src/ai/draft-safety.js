// Decides what a draft may say, and checks in code that it says nothing else.
const FIELD_QUESTIONS = {
  orderId: 'the order ID, which looks like RF-1001',
  reason: 'the reason for the request',
  itemCondition: 'the condition of the item now (unopened, opened, used or damaged)',
};

const REFUSALS = {
  R1: 'we could not match this request to a delivered order on this account that has not already been settled',
  R2: 'final-sale items are only covered if they arrive damaged or are the wrong item',
  R3: 'damaged or wrong items need to be reported within 30 days of delivery',
  R4: 'requests like this need to be made within 14 days of delivery',
  R5: 'items returned after a change of mind need to be unopened and unused',
};

const rupees = (amount) => `₹${amount.toLocaleString('en-IN')}`;
const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

function guidanceFor({ outcome, amountInr, missingFields, ruleId }) {
  if (outcome === 'eligible') {
    return {
      decision: 'The refund is approved.',
      guidance: `Say their refund of ${rupees(amountInr)} has been approved. Apologise briefly for the trouble. Do not say when the money will arrive.`,
    };
  }
  if (outcome === 'needs_information') {
    return {
      decision: 'No decision yet. More information is needed.',
      guidance: `Thank them and ask for ${list(missingFields.map((f) => FIELD_QUESTIONS[f]))}. Do not say what the result will be.`,
    };
  }
  return {
    decision: 'The request is declined.',
    guidance: `Say we are sorry but cannot offer a refund, because ${REFUSALS[ruleId]}. Do not offer anything else instead, and do not add details about the item.`,
  };
}

function fallbackReply(facts) {
  const { outcome, firstName, itemName, amountInr, missingFields, ruleId } = facts;
  const item = itemName === 'your order' ? itemName : `your ${itemName}`;
  const body = {
    eligible: () => `Thank you for contacting us about ${item}. We are sorry for the trouble. Your refund of ${rupees(amountInr)} has been approved.`,
    needs_information: () => `Thank you for contacting us. So that we can look into this, please send us ${list(missingFields.map((f) => FIELD_QUESTIONS[f]))}.`,
    not_eligible: () => `Thank you for contacting us about ${item}. We are sorry, but we cannot offer a refund because ${REFUSALS[ruleId]}.`,
  }[outcome]();
  return `Hi ${firstName},\n\n${body}\n\nRefundFlow Support`;
}

const REMEDY = /\b(refund\w*|reimburs\w*|money back|pay(ing)? you back|compensat\w*|replac\w*|exchang\w*|voucher|coupon|discount|store credit|credit(ed)?)\b|₹|\brs\.?\s*\d|\binr\b/i;
// Phrases that name the topic without offering anything, and our signature.
const TOPIC = /\b(refund|return|replacement|exchange)\s+(request|enquiry|inquiry|query|policy|case)\b|\bRefundFlow\b/gi;
// A refusal must refuse the remedy itself. "Don't worry" or "we cannot thank
// you enough" next to the word refund is not a refusal.
const REFUSED_BEFORE = /\b(cannot|can not|can't|could not|couldn't|unable to|not able to|will not|won't|not be able to|not in a position to)\s+(be\s+)?(offer|issue|process|provide|approve|give|make|grant|accept|complete|arrange|refund|reimburse|replace|exchange|compensate)/i;
const REFUSED_AFTER = /\b(is|are|was|were|be|been)\s+(not|declined|refused)\b|\b(isn't|aren't|wasn't)\s+(possible|available|eligible|approved)\b|\bnot (eligible|possible|available)\b|\bhave (had to )?declined?\b/i;
// Stating the time limit is not an offer: "Refunds must be requested within 14 days of delivery".
const POLICY_LIMIT = /\brefunds\b[^.]*\b(must|need to|have to) be (made|requested|reported) within (14|30) days of delivery\b/i;
const CLAUSE_END = /\b(but|however|although|though|instead|nevertheless|still|yet|while|and|so|because|as)\b|[.!?;:,\n]/i;
const TIMING = /\b(within|in|takes?|up to)\s+(the next\s+)?(\d+|one|two|three|few|several|a few)[\s-]*(\d+\s*)?(to\s+\d+\s*)?(hours?|(business |working )?days?|weeks?)\b/i;

// Returns the problem, or null if the draft is safe. It is strict on purpose:
// a wrongly rejected draft only costs us a fixed reply.
function checkDraft(reply, { outcome, amountInr }) {
  if (/[^\p{Script=Latin}\p{Script=Common}]/u.test(reply)) return 'The reply must be in English.';
  if (/https?:|www\.|\S+@\S+/i.test(reply)) return 'The reply must not contain links or addresses.';

  if (outcome === 'eligible') {
    if (TIMING.test(reply)) return 'The reply must not say when the money will arrive.';
    const amounts = [...reply.matchAll(/(?:₹|\brs\.?|\binr)\s*([\d,]+(?:\.\d+)?)/gi)].map((m) => Number(m[1].replace(/,/g, '')));
    if (amounts.some((a) => a !== amountInr)) return 'The reply states a wrong amount.';
    if (/\b(replacement|voucher|coupon|discount|store credit)\b/i.test(reply)) return 'The reply offers something that was not approved.';
    return null;
  }

  // Not approved: any clause that mentions a remedy must clearly refuse it.
  const clauses = reply.replace(/[’‘]/g, "'").replace(TOPIC, 'request').split(CLAUSE_END).filter(Boolean);
  if (clauses.some((c) => REMEDY.test(c) && !REFUSED_BEFORE.test(c) && !REFUSED_AFTER.test(c) && !POLICY_LIMIT.test(c))) {
    return 'The reply suggests a refund or other remedy that was not approved.';
  }
  return null;
}

module.exports = { checkDraft, fallbackReply, guidanceFor };
