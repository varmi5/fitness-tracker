ALTER TABLE nutrition_preference
  ADD COLUMN IF NOT EXISTS meal_photos_enabled boolean NOT NULL DEFAULT false;

ALTER TABLE meal
  ADD COLUMN IF NOT EXISTS photo_data text;
