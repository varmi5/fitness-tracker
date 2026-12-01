ALTER TABLE nutrition_preference
  DROP CONSTRAINT IF EXISTS nutrition_preference_preferred_energy_source_check,
  ADD CONSTRAINT nutrition_preference_preferred_energy_source_check
    CHECK (preferred_energy_source IN ('google', 'apple', 'health_connect', 'samsung', 'garmin', 'garmin_personal', 'whoop', 'oura', 'polar', 'suunto', 'strava', 'withings', 'manual'));

ALTER TABLE daily_energy
  DROP CONSTRAINT IF EXISTS daily_energy_source_check,
  ADD CONSTRAINT daily_energy_source_check
    CHECK (source IN ('google', 'apple', 'health_connect', 'samsung', 'garmin', 'garmin_personal', 'whoop', 'oura', 'polar', 'suunto', 'strava', 'withings', 'manual'));

ALTER TABLE daily_recovery
  DROP CONSTRAINT IF EXISTS daily_recovery_source_check,
  ADD CONSTRAINT daily_recovery_source_check
    CHECK (source IN ('google', 'apple', 'health_connect', 'samsung', 'garmin', 'garmin_personal', 'whoop', 'oura', 'polar', 'suunto', 'strava', 'withings', 'manual'));

ALTER TABLE daily_workout
  DROP CONSTRAINT IF EXISTS daily_workout_source_check,
  ADD CONSTRAINT daily_workout_source_check
    CHECK (source IN ('google', 'apple', 'health_connect', 'samsung', 'garmin', 'garmin_personal', 'whoop', 'oura', 'polar', 'suunto', 'strava', 'withings', 'manual'));
