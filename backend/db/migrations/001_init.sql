CREATE TABLE orders (
  id             text PRIMARY KEY,
  customer_name  text NOT NULL,
  customer_email text NOT NULL,
  item_name      text NOT NULL,
  category       text NOT NULL,
  amount_inr     integer NOT NULL CHECK (amount_inr > 0),
  status         text NOT NULL CHECK (status IN ('placed', 'shipped', 'delivered', 'refunded')),
  final_sale     boolean NOT NULL DEFAULT false,
  ordered_at     date NOT NULL,
  delivered_at   date,
  CHECK (status NOT IN ('delivered', 'refunded') OR delivered_at IS NOT NULL)
);

CREATE TABLE policy_rules (
  id         text PRIMARY KEY,
  priority   integer NOT NULL UNIQUE,
  text       text NOT NULL,
  conditions jsonb NOT NULL,
  outcome    text NOT NULL CHECK (outcome IN ('eligible', 'not_eligible')),
  approver   text CHECK (approver IN ('agent', 'manager'))
);

CREATE TABLE staff_users (
  id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username      text NOT NULL UNIQUE,
  display_name  text NOT NULL,
  role          text NOT NULL CHECK (role IN ('agent', 'manager')),
  password_hash text NOT NULL
);

CREATE SEQUENCE case_number START 1001;

-- order_id is what the customer claimed, so it may not match a real order.
CREATE TABLE cases (
  id               text PRIMARY KEY DEFAULT 'CASE-' || nextval('case_number'),
  customer_email   text NOT NULL,
  customer_message text NOT NULL,
  order_id         text,
  reason           text CHECK (reason IN ('damaged', 'wrong_item', 'late_delivery', 'changed_mind', 'other')),
  item_condition   text CHECK (item_condition IN ('unopened', 'opened', 'used', 'damaged')),
  requested_action text CHECK (requested_action IN ('refund', 'replacement', 'return', 'other')),
  photo_urls       jsonb NOT NULL DEFAULT '[]',
  status           text NOT NULL DEFAULT 'new'
                   CHECK (status IN ('new', 'awaiting_approval', 'escalated', 'decided', 'closed')),
  policy_result    jsonb,
  draft_reply      text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  closed_at        timestamptz
);
CREATE INDEX cases_status_created ON cases (status, created_at);

CREATE TABLE escalations (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  case_id    text NOT NULL UNIQUE REFERENCES cases (id),
  reason     text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One final human decision per case.
CREATE TABLE decisions (
  id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  case_id       text NOT NULL UNIQUE REFERENCES cases (id),
  staff_id      integer NOT NULL REFERENCES staff_users (id),
  action        text NOT NULL CHECK (action IN ('approve', 'reject')),
  reply         text NOT NULL,
  reply_edited  boolean, -- null when there was no drafted reply to edit
  note          text,
  policy_result jsonb NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- The unique columns stop a second refund for a case or an order.
CREATE TABLE refunds (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  case_id    text NOT NULL UNIQUE REFERENCES cases (id),
  order_id   text NOT NULL UNIQUE REFERENCES orders (id),
  amount_inr integer NOT NULL CHECK (amount_inr > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notifications (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  case_id    text NOT NULL UNIQUE REFERENCES cases (id),
  message    text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  case_id        text REFERENCES cases (id),
  actor_type     text NOT NULL CHECK (actor_type IN ('assistant', 'orchestrator', 'staff', 'model', 'system')),
  actor_id       text NOT NULL,
  event          text NOT NULL,
  details        jsonb NOT NULL DEFAULT '{}',
  prompt_version text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_case ON audit_log (case_id, id);

CREATE FUNCTION reject_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only';
END $$;

CREATE TRIGGER audit_log_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION reject_audit_change();
