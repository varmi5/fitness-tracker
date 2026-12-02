ALTER TABLE nutrition_preference
  ADD COLUMN IF NOT EXISTS step_day_mode TEXT NOT NULL DEFAULT 'calendar';
