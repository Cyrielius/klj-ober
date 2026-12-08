-- Apart timer-geluid voor de eten-keuken (zelf te uploaden, net als het meldingsgeluid).
ALTER TABLE klj_sessions ADD COLUMN IF NOT EXISTS timer_sound_type text;
ALTER TABLE klj_sessions ADD COLUMN IF NOT EXISTS timer_sound_url text;
