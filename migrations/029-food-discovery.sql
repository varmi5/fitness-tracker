ALTER TABLE saved_food ADD COLUMN IF NOT EXISTS details jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE saved_food ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS saved_food_favourite_idx ON saved_food (user_id, id) WHERE is_favourite;
CREATE INDEX IF NOT EXISTS saved_food_source_idx ON saved_food (user_id, source_id);
CREATE INDEX IF NOT EXISTS meal_item_user_meal_idx ON meal_item (user_id, meal_id);
