-- A question to the customer while the case is still open. Cleared when they answer.
ALTER TABLE cases
  ADD COLUMN question    text,
  ADD COLUMN question_at timestamptz;

-- Time a person had the case open on screen before deciding, measured by the dashboard.
ALTER TABLE decisions
  ADD COLUMN handling_seconds integer CHECK (handling_seconds BETWEEN 0 AND 86400);
