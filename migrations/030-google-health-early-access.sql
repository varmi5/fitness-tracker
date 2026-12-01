CREATE TABLE IF NOT EXISTS google_access_request (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  revision uuid NOT NULL UNIQUE,
  google_email text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'revoked')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  approved_at timestamptz,
  approved_by text REFERENCES "user"(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS google_access_request_queue_idx
  ON google_access_request (status, requested_at);

CREATE TABLE IF NOT EXISTS google_access_notice (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  event_key text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('invite', 'approved', 'reconnect')),
  created_at timestamptz NOT NULL DEFAULT now(),
  attempted_at timestamptz,
  delivered_at timestamptz,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, event_key)
);

CREATE INDEX IF NOT EXISTS google_access_notice_pending_idx
  ON google_access_notice (next_attempt_at) WHERE attempted_at IS NULL;
