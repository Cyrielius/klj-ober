-- Eigen geluid voor nieuwe bestellingen in de eten-keuken (zelf te uploaden).
ALTER TABLE klj_sessions ADD COLUMN IF NOT EXISTS food_sound_type text;
ALTER TABLE klj_sessions ADD COLUMN IF NOT EXISTS food_sound_url text;
