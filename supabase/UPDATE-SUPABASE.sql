-- ============================================================
-- KLJ bestelsysteem — update voor een BESTAANDE database
-- Plak dit hele bestand in Supabase > SQL Editor > Run.
-- Veilig om meerdere keren uit te voeren.
-- ============================================================

-- Producten: inkoopprijs, keuken (drank of eten) en bereidingstijd voor de timer
ALTER TABLE klj_products ADD COLUMN IF NOT EXISTS cost_price numeric;
ALTER TABLE klj_products ADD COLUMN IF NOT EXISTS station text NOT NULL DEFAULT 'drink';
ALTER TABLE klj_products ADD COLUMN IF NOT EXISTS prep_seconds integer;

-- Bestellingen: elk deel (drank / eten) is een eigen rij, group_id koppelt ze aan elkaar
ALTER TABLE klj_orders ADD COLUMN IF NOT EXISTS station text NOT NULL DEFAULT 'drink';
ALTER TABLE klj_orders ADD COLUMN IF NOT EXISTS group_id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE klj_orders ADD COLUMN IF NOT EXISTS client_order_id text;
CREATE INDEX IF NOT EXISTS klj_orders_group_idx ON klj_orders (group_id);
CREATE UNIQUE INDEX IF NOT EXISTS klj_orders_client_order_station_uq
  ON klj_orders (session_id, client_order_id, station)
  WHERE client_order_id IS NOT NULL;

-- Evenement afsluiten (leeg = open)
ALTER TABLE klj_sessions ADD COLUMN IF NOT EXISTS closed_at timestamptz;

-- Personeel: werkt in keuken eten (drank blijft de bestaande kolom is_working)
ALTER TABLE klj_kitchen_workers ADD COLUMN IF NOT EXISTS is_working_food boolean NOT NULL DEFAULT false;

-- Pushmeldingen per keuken (enkel nodig als je pushmeldingen gebruikt)
ALTER TABLE IF EXISTS klj_push_subscriptions ADD COLUMN IF NOT EXISTS station text;
DO $$ BEGIN
  IF to_regclass('public.klj_push_subscriptions') IS NOT NULL THEN
    DROP POLICY IF EXISTS "anon_select_push_subscriptions" ON klj_push_subscriptions;
    CREATE POLICY "anon_select_push_subscriptions" ON klj_push_subscriptions FOR SELECT TO anon, authenticated USING (true);
    DROP POLICY IF EXISTS "anon_delete_push_subscriptions" ON klj_push_subscriptions;
    CREATE POLICY "anon_delete_push_subscriptions" ON klj_push_subscriptions FOR DELETE TO anon, authenticated USING (true);
  END IF;
END $$;

-- Apart timer-geluid voor de eten-keuken
ALTER TABLE klj_sessions ADD COLUMN IF NOT EXISTS timer_sound_type text;
ALTER TABLE klj_sessions ADD COLUMN IF NOT EXISTS timer_sound_url text;

-- Eigen geluid voor nieuwe bestellingen in de eten-keuken
ALTER TABLE klj_sessions ADD COLUMN IF NOT EXISTS food_sound_type text;
ALTER TABLE klj_sessions ADD COLUMN IF NOT EXISTS food_sound_url text;

-- Controle: dit moet 13 rijen tonen (alle nieuwe kolommen)
SELECT table_name, column_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (table_name, column_name) IN (
    ('klj_products','cost_price'), ('klj_products','station'), ('klj_products','prep_seconds'),
    ('klj_orders','station'), ('klj_orders','group_id'), ('klj_orders','client_order_id'),
    ('klj_sessions','closed_at'), ('klj_sessions','timer_sound_type'), ('klj_sessions','timer_sound_url'),
    ('klj_sessions','food_sound_type'), ('klj_sessions','food_sound_url'),
    ('klj_kitchen_workers','is_working_food'),
    ('klj_push_subscriptions','station')
  )
ORDER BY table_name, column_name;
