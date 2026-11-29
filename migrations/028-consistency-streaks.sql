CREATE TABLE IF NOT EXISTS alcohol_checkin (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  day date NOT NULL,
  drank boolean NOT NULL,
  PRIMARY KEY (user_id, day)
);

ALTER TABLE reminder_preference
  ADD COLUMN IF NOT EXISTS streak_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS streak_time text NOT NULL DEFAULT '18:30';

ALTER TABLE reminder_delivery ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'meal';
ALTER TABLE reminder_delivery DROP CONSTRAINT IF EXISTS reminder_delivery_pkey;
ALTER TABLE reminder_delivery ADD PRIMARY KEY (user_id, day, time, subscription_id, kind);
CREATE UNIQUE INDEX IF NOT EXISTS reminder_delivery_streak_once_idx
  ON reminder_delivery (user_id, day, subscription_id) WHERE kind = 'streak';
