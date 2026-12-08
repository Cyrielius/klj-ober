-- Inkoopprijs, eten/drank-keuken (bestelling splitsen) en evenement afsluiten.
-- Veilig om meerdere keren uit te voeren.

-- Producten: inkoopprijs, station (drank of eten) en bereidingstijd voor de timer
ALTER TABLE klj_products ADD COLUMN IF NOT EXISTS cost_price numeric;
ALTER TABLE klj_products ADD COLUMN IF NOT EXISTS station text NOT NULL DEFAULT 'drink';
ALTER TABLE klj_products ADD COLUMN IF NOT EXISTS prep_seconds integer;

-- Bestellingen: elk deel (drank / eten) is een eigen rij; group_id koppelt ze aan elkaar
ALTER TABLE klj_orders ADD COLUMN IF NOT EXISTS station text NOT NULL DEFAULT 'drink';
ALTER TABLE klj_orders ADD COLUMN IF NOT EXISTS group_id uuid NOT NULL DEFAULT gen_random_uuid();
CREATE INDEX IF NOT EXISTS klj_orders_group_idx ON klj_orders (group_id);

-- Evenement afsluiten (leeg = open)
ALTER TABLE klj_sessions ADD COLUMN IF NOT EXISTS closed_at timestamptz;

-- Pushmeldingen per keuken (drank of eten)
ALTER TABLE klj_push_subscriptions ADD COLUMN IF NOT EXISTS station text;
