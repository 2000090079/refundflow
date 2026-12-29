const { z } = require('zod');

const REASONS = ['damaged', 'wrong_item', 'late_delivery', 'changed_mind', 'other'];
const CONDITIONS = ['unopened', 'opened', 'used', 'damaged'];
const ACTIONS = ['refund', 'replacement', 'return', 'other'];
const STATUSES = ['new', 'awaiting_approval', 'escalated', 'decided', 'closed'];

const orderId = z.string().trim().toUpperCase().regex(/^RF-\d{4}$/, 'must look like RF-1001');
const caseId = z.string().trim().toUpperCase().regex(/^CASE-\d{1,9}$/, 'must look like CASE-1001');
const email = z.string().trim().toLowerCase().pipe(z.email().max(200));

const caseFields = {
  orderId: orderId.nullable(),
  reason: z.enum(REASONS).nullable(),
  itemCondition: z.enum(CONDITIONS).nullable(),
  requestedAction: z.enum(ACTIONS).nullable(),
};

const caseRef = z.strictObject({ caseId });

module.exports = {
  REASONS,
  CONDITIONS,
  ACTIONS,
  caseRef,
  orderParams: z.object({ id: orderId }),
  caseParams: z.object({ id: caseId }),
  photoParams: z.object({ id: caseId, photoId: z.coerce.number().int().min(1).max(2 ** 31 - 1) }),
  statusQuery: z.object({ email }),

  login: z.strictObject({ username: z.string().min(1).max(100), password: z.string().min(1).max(200) }),

  // For a case, the facts come from the case itself, so callers cannot supply them.
  policyCheck: z.union(
    [
      caseRef,
      z.strictObject({
        orderId,
        reason: caseFields.reason.optional(),
        itemCondition: caseFields.itemCondition.optional(),
      }),
    ],
    { error: 'send either caseId alone, or orderId with optional reason and itemCondition' },
  ),

  newCase: z.strictObject({
    customerEmail: email,
    message: z.string().trim().min(1).max(5000),
    ...z.object(caseFields).partial().shape,
  }),

  // The demo page sends only what the customer typed; the rest is worked out later.
  publicCase: z.strictObject({
    customerEmail: email,
    message: z.string().trim().min(10, 'please describe the problem').max(2000),
    orderId: orderId.nullable().optional(),
  }),
  publicStatus: z.strictObject({ caseId, email }),

  listCases: z.object({
    status: z.enum(STATUSES).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).default(0),
  }),

  updateCase: z
    .strictObject({
      ...z.object(caseFields).partial().shape,
      decision: z
        .strictObject({
          action: z.enum(['approve', 'reject']),
          reply: z.string().trim().min(1).max(5000),
          note: z.string().trim().max(1000).optional(),
          handlingSeconds: z.number().int().min(0).max(86_400).optional(),
        })
        .optional(),
    })
    .refine((body) => Object.keys(body).length > 0, 'nothing to update'),

  question: z.strictObject({ message: z.string().trim().min(1).max(2000) }),
  publicDetails: z.strictObject({
    email,
    message: z.string().trim().min(2, 'please add the details').max(1000),
  }),

  escalation: z.strictObject({ caseId, reason: z.string().trim().min(1).max(500) }),
};
