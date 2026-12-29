-- Photos are stored here because the host's disk is wiped on every restart.
CREATE TABLE case_photos (
  id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  case_id      text NOT NULL REFERENCES cases (id),
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  data         bytea NOT NULL CHECK (octet_length(data) <= 2097152),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX case_photos_case ON case_photos (case_id, id);

-- Links supplied by customers are replaced by uploads.
ALTER TABLE cases DROP COLUMN photo_urls;
