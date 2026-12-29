-- Every model output, including failed attempts. Kept separate from the case
-- so that human edits never overwrite what the model suggested.
CREATE TABLE ai_suggestions (
  id             integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  case_id        text NOT NULL REFERENCES cases (id),
  kind           text NOT NULL CHECK (kind IN ('extraction', 'classification', 'draft')),
  status         text NOT NULL CHECK (status IN ('ok', 'fallback', 'failed')),
  output         jsonb,
  confidence     jsonb,
  problem        text,
  model          text NOT NULL,
  prompt_version text NOT NULL,
  attempts       integer NOT NULL,
  input_tokens   integer NOT NULL DEFAULT 0,
  output_tokens  integer NOT NULL DEFAULT 0,
  latency_ms     integer NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_suggestions_case ON ai_suggestions (case_id, kind, id DESC);
