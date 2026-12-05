ALTER TABLE nutrition_preference
  ADD COLUMN IF NOT EXISTS wearable_profile text NOT NULL DEFAULT 'full',
  ADD COLUMN IF NOT EXISTS phone_steps_enabled boolean NOT NULL DEFAULT false;
