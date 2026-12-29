export const STATUS = {
  new: 'New',
  awaiting_approval: 'Awaiting approval',
  escalated: 'With a manager',
  decided: 'Not finished',
  closed: 'Closed',
};
export const REASON = {
  damaged: 'Damaged', wrong_item: 'Wrong item', late_delivery: 'Late delivery', changed_mind: 'Changed their mind', other: 'Other',
};
export const CONDITION = { unopened: 'Unopened', opened: 'Opened', used: 'Used', damaged: 'Damaged' };
export const ACTION = { refund: 'Refund', replacement: 'Replacement', return: 'Return', other: 'Other' };
export const RECOMMENDATION = {
  approve: 'Approve', reject: 'Reject', escalate: 'Manager decides', ask_customer: 'Ask for details',
};
export const FIELD = { orderId: 'order ID', reason: 'reason', itemCondition: 'item condition' };
const EVENT = {
  case_created: 'Request received',
  extraction_suggested: 'Message read',
  classification_suggested: 'Reason suggested',
  draft_suggested: 'Reply drafted',
  policy_checked: 'Policy checked',
  fields_edited: 'Details corrected',
  photo_added: 'Photo added',
  customer_asked: 'Question sent to customer',
  details_added: 'Customer answered',
  case_escalated: 'Sent to a manager',
  refund_created: 'Refund recorded',
  customer_notified: 'Reply sent',
};
const ACTOR = { assistant: 'Customer chat', orchestrator: 'Refund Ops Agent', model: 'Granite', system: 'RefundFlow' };

export const eventLabel = ({ event, details }) => {
  if (event === 'decision_recorded') return details.action === 'approve' ? 'Approved' : 'Rejected';
  if (event === 'policy_checked' && details.rule) return `Policy checked: rule ${details.rule}`;
  return EVENT[event] ?? event;
};
export const actorLabel = ({ actorType, actorId }) => ACTOR[actorType] ?? actorId;

export const rupees = (n) => (n == null ? '' : `₹${n.toLocaleString('en-IN')}`);
export const dateTime = (iso) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not yet');

export function duration(seconds) {
  if (seconds == null) return 'No data yet';
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h ${Math.floor((seconds % 3600) / 60)} min`;
  const days = Math.floor(seconds / 86_400);
  return `${days} ${days === 1 ? 'day' : 'days'} ${Math.floor((seconds % 86_400) / 3600)} h`;
}
