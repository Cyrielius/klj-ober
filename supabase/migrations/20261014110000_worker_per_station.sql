-- Personeel kan per keuken aangeduid worden als "werkt": drank (is_working, zoals voorheen) en/of eten.
ALTER TABLE klj_kitchen_workers ADD COLUMN IF NOT EXISTS is_working_food boolean NOT NULL DEFAULT false;
