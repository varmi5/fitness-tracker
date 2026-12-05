CREATE TABLE IF NOT EXISTS scheduled_notification (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '/',
  send_at TIMESTAMPTZ NOT NULL,
  repeat TEXT NOT NULL DEFAULT 'once',
  local_time TEXT,
  enabled BOOLEAN NOT NULL DEFAULT true,
  last_sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS scheduled_notification_user_send_idx
  ON scheduled_notification (user_id, enabled, send_at);
