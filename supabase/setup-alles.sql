-- ============================================================
-- KLJ Bestelsysteem — volledige database-setup (1x plakken in de Supabase SQL Editor)
-- Bevat alle migraties in de juiste volgorde. Veilig om opnieuw te draaien.
-- ============================================================


-- >>>>>> 20261007071918_klj_full_schema_with_boxes.sql
/*
# KLJ Bestelsysteem — Full schema with boxen feature

This migration:
1. Drops the old test tables from the previous iteration
2. Creates the full KLJ schema matching the GitHub repo
3. Adds boxen (product bundles) feature tables
4. Sets up RLS, RPCs, storage buckets, and realtime

## Tables
- klj_sessions, klj_products, klj_tables, klj_orders, klj_order_events
- klj_kitchen_sessions, klj_print_queue
- klj_boxes, klj_box_items (NEW: product bundles for the boxen feature)
*/

-- ============================================================
-- 0. Drop old test tables
-- ============================================================
DROP TABLE IF EXISTS order_items CASCADE;
DROP TABLE IF EXISTS orders CASCADE;
DROP TABLE IF EXISTS box_items CASCADE;
DROP TABLE IF EXISTS boxes CASCADE;
DROP TABLE IF EXISTS workers CASCADE;
DROP TABLE IF EXISTS products CASCADE;

-- ============================================================
-- 1. klj_sessions
-- ============================================================
CREATE TABLE IF NOT EXISTS klj_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  pin text NOT NULL,
  event_name text NOT NULL,
  vakje_value numeric NOT NULL DEFAULT 0.50,
  next_order_num integer NOT NULL DEFAULT 1,
  timer_yellow integer NOT NULL DEFAULT 5,
  timer_orange integer NOT NULL DEFAULT 8,
  timer_red integer NOT NULL DEFAULT 10,
  timer_critical integer NOT NULL DEFAULT 15,
  auto_print boolean NOT NULL DEFAULT true,
  workflow_mode text NOT NULL DEFAULT 'efficient',
  sound_type text NOT NULL DEFAULT 'beep',
  sound_url text,
  logo_url text,
  meedoen_confirmation boolean DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE klj_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_sessions" ON klj_sessions;
CREATE POLICY "anon_select_sessions" ON klj_sessions FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_sessions" ON klj_sessions;
CREATE POLICY "anon_insert_sessions" ON klj_sessions FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_sessions" ON klj_sessions;
CREATE POLICY "anon_update_sessions" ON klj_sessions FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_sessions" ON klj_sessions;
CREATE POLICY "anon_delete_sessions" ON klj_sessions FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- 2. klj_products
-- ============================================================
CREATE TABLE IF NOT EXISTS klj_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES klj_sessions(id) ON DELETE CASCADE,
  name text NOT NULL,
  price numeric NOT NULL DEFAULT 0,
  emoji text NOT NULL DEFAULT '🛒',
  category text NOT NULL DEFAULT 'Overige',
  available boolean NOT NULL DEFAULT true,
  availability text NOT NULL DEFAULT 'available',
  sort_order integer NOT NULL DEFAULT 0,
  photo_url text,
  vakjes_override integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE klj_products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_products" ON klj_products;
CREATE POLICY "anon_select_products" ON klj_products FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_products" ON klj_products;
CREATE POLICY "anon_insert_products" ON klj_products FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_products" ON klj_products;
CREATE POLICY "anon_update_products" ON klj_products FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_products" ON klj_products;
CREATE POLICY "anon_delete_products" ON klj_products FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- 3. klj_tables (legacy)
-- ============================================================
CREATE TABLE IF NOT EXISTS klj_tables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES klj_sessions(id) ON DELETE CASCADE,
  name text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE klj_tables ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_tables" ON klj_tables;
CREATE POLICY "anon_select_tables" ON klj_tables FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_tables" ON klj_tables;
CREATE POLICY "anon_insert_tables" ON klj_tables FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_tables" ON klj_tables;
CREATE POLICY "anon_update_tables" ON klj_tables FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_tables" ON klj_tables;
CREATE POLICY "anon_delete_tables" ON klj_tables FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- 4. klj_orders
-- ============================================================
CREATE TABLE IF NOT EXISTS klj_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES klj_sessions(id) ON DELETE CASCADE,
  num integer NOT NULL,
  table_name text NOT NULL,
  waiter text NOT NULL,
  items jsonb NOT NULL DEFAULT '[]',
  total numeric NOT NULL DEFAULT 0,
  vakjes integer NOT NULL DEFAULT 0,
  note text,
  status text NOT NULL DEFAULT 'pending',
  cancel_reason text,
  completed_at timestamptz,
  picked_up_at timestamptz,
  made_at timestamptz,
  kitchen_claimed_by text,
  kitchen_claimed_session_id text,
  kitchen_claimed_at timestamptz,
  kitchen_joined_by text[] DEFAULT '{}',
  join_request_by text,
  join_request_session_id text,
  join_request_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE klj_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_orders" ON klj_orders;
CREATE POLICY "anon_select_orders" ON klj_orders FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_orders" ON klj_orders;
CREATE POLICY "anon_insert_orders" ON klj_orders FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_orders" ON klj_orders;
CREATE POLICY "anon_update_orders" ON klj_orders FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_orders" ON klj_orders;
CREATE POLICY "anon_delete_orders" ON klj_orders FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- 5. klj_order_events
-- ============================================================
CREATE TABLE IF NOT EXISTS klj_order_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES klj_orders(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES klj_sessions(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  waiter text,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE klj_order_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_order_events" ON klj_order_events;
CREATE POLICY "anon_select_order_events" ON klj_order_events FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_order_events" ON klj_order_events;
CREATE POLICY "anon_insert_order_events" ON klj_order_events FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_order_events" ON klj_order_events;
CREATE POLICY "anon_update_order_events" ON klj_order_events FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_order_events" ON klj_order_events;
CREATE POLICY "anon_delete_order_events" ON klj_order_events FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- 6. klj_kitchen_sessions
-- ============================================================
CREATE TABLE IF NOT EXISTS klj_kitchen_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES klj_sessions(id) ON DELETE CASCADE,
  worker_session_id text UNIQUE NOT NULL,
  name text NOT NULL,
  current_order_id uuid REFERENCES klj_orders(id) ON DELETE SET NULL,
  last_heartbeat_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now()
);

ALTER TABLE klj_kitchen_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_kitchen_sessions" ON klj_kitchen_sessions;
CREATE POLICY "anon_select_kitchen_sessions" ON klj_kitchen_sessions FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_kitchen_sessions" ON klj_kitchen_sessions;
CREATE POLICY "anon_insert_kitchen_sessions" ON klj_kitchen_sessions FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_kitchen_sessions" ON klj_kitchen_sessions;
CREATE POLICY "anon_update_kitchen_sessions" ON klj_kitchen_sessions FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_kitchen_sessions" ON klj_kitchen_sessions;
CREATE POLICY "anon_delete_kitchen_sessions" ON klj_kitchen_sessions FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- 7. klj_print_queue
-- ============================================================
CREATE TABLE IF NOT EXISTS klj_print_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES klj_sessions(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES klj_orders(id) ON DELETE CASCADE,
  order_num integer NOT NULL,
  requested_by text,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE klj_print_queue ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_print_queue" ON klj_print_queue;
CREATE POLICY "anon_select_print_queue" ON klj_print_queue FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_print_queue" ON klj_print_queue;
CREATE POLICY "anon_insert_print_queue" ON klj_print_queue FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_print_queue" ON klj_print_queue;
CREATE POLICY "anon_update_print_queue" ON klj_print_queue FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_print_queue" ON klj_print_queue;
CREATE POLICY "anon_delete_print_queue" ON klj_print_queue FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- 8. klj_boxes (NEW: product bundles)
-- ============================================================
CREATE TABLE IF NOT EXISTS klj_boxes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES klj_sessions(id) ON DELETE CASCADE,
  name text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE klj_boxes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_boxes" ON klj_boxes;
CREATE POLICY "anon_select_boxes" ON klj_boxes FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_boxes" ON klj_boxes;
CREATE POLICY "anon_insert_boxes" ON klj_boxes FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_boxes" ON klj_boxes;
CREATE POLICY "anon_update_boxes" ON klj_boxes FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_boxes" ON klj_boxes;
CREATE POLICY "anon_delete_boxes" ON klj_boxes FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- 9. klj_box_items (NEW: products inside boxes)
-- ============================================================
CREATE TABLE IF NOT EXISTS klj_box_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  box_id uuid NOT NULL REFERENCES klj_boxes(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES klj_products(id) ON DELETE CASCADE,
  quantity integer NOT NULL DEFAULT 1
);

ALTER TABLE klj_box_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_box_items" ON klj_box_items;
CREATE POLICY "anon_select_box_items" ON klj_box_items FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_box_items" ON klj_box_items;
CREATE POLICY "anon_insert_box_items" ON klj_box_items FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_box_items" ON klj_box_items;
CREATE POLICY "anon_update_box_items" ON klj_box_items FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_box_items" ON klj_box_items;
CREATE POLICY "anon_delete_box_items" ON klj_box_items FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- 10. RPCs
-- ============================================================
CREATE OR REPLACE FUNCTION klj_claim_order_num(p_session_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  next_num integer;
BEGIN
  SELECT next_order_num INTO next_num FROM klj_sessions WHERE id = p_session_id FOR UPDATE;
  IF next_num IS NULL THEN
    RAISE EXCEPTION 'Session not found';
  END IF;
  UPDATE klj_sessions SET next_order_num = next_num + 1 WHERE id = p_session_id;
  RETURN next_num;
END;
$$;

CREATE OR REPLACE FUNCTION klj_cleanup_stale_kitchen_claims(max_age_seconds integer DEFAULT 15)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE klj_orders
  SET kitchen_claimed_by = NULL,
      kitchen_claimed_session_id = NULL,
      kitchen_claimed_at = NULL
  WHERE kitchen_claimed_session_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM klj_kitchen_sessions ks
      WHERE ks.worker_session_id = klj_orders.kitchen_claimed_session_id
        AND ks.last_heartbeat_at > now() - (max_age_seconds || ' seconds')::interval
    );
END;
$$;

-- ============================================================
-- 11. Storage buckets
-- ============================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('klj-sounds', 'klj-sounds', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public)
VALUES ('klj-logos', 'klj-logos', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "anon_read_sounds" ON storage.objects;
CREATE POLICY "anon_read_sounds" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'klj-sounds');

DROP POLICY IF EXISTS "anon_write_sounds" ON storage.objects;
CREATE POLICY "anon_write_sounds" ON storage.objects
  FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'klj-sounds');

DROP POLICY IF EXISTS "anon_update_sounds" ON storage.objects;
CREATE POLICY "anon_update_sounds" ON storage.objects
  FOR UPDATE TO anon, authenticated
  USING (bucket_id = 'klj-sounds') WITH CHECK (bucket_id = 'klj-sounds');

DROP POLICY IF EXISTS "anon_read_logos" ON storage.objects;
CREATE POLICY "anon_read_logos" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'klj-logos');

DROP POLICY IF EXISTS "anon_write_logos" ON storage.objects;
CREATE POLICY "anon_write_logos" ON storage.objects
  FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'klj-logos');

DROP POLICY IF EXISTS "anon_update_logos" ON storage.objects;
CREATE POLICY "anon_update_logos" ON storage.objects
  FOR UPDATE TO anon, authenticated
  USING (bucket_id = 'klj-logos') WITH CHECK (bucket_id = 'klj-logos');

-- ============================================================
-- 12. Indexes
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_orders_session_status ON klj_orders(session_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_claimed_session ON klj_orders(kitchen_claimed_session_id);
CREATE INDEX IF NOT EXISTS idx_kitchen_sessions_session ON klj_kitchen_sessions(session_id);
CREATE INDEX IF NOT EXISTS idx_print_queue_session ON klj_print_queue(session_id);
CREATE INDEX IF NOT EXISTS idx_boxes_session ON klj_boxes(session_id);
CREATE INDEX IF NOT EXISTS idx_box_items_box ON klj_box_items(box_id);

-- ============================================================
-- 13. Realtime publication
-- ============================================================
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='klj_kitchen_sessions') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE klj_kitchen_sessions;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='klj_print_queue') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE klj_print_queue;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='klj_boxes') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE klj_boxes;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='klj_box_items') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE klj_box_items;
  END IF;
END $$;


-- >>>>>> 20261007072455_add_is_working_column.sql
/*
# Add is_working column to klj_kitchen_sessions + assigned_to to order items

1. klj_kitchen_sessions: add is_working boolean (for task auto-assignment)
2. Notes: The assigned_to field on order items is stored inside the jsonb items array,
   so no schema change needed for that.
*/

ALTER TABLE klj_kitchen_sessions ADD COLUMN IF NOT EXISTS is_working boolean NOT NULL DEFAULT false;


-- >>>>>> 20261008080507_add_realtime_publication.sql
/*
# Enable realtime on critical tables

## Problem
The Supabase realtime publication (`supabase_realtime`) was missing the most
important tables: `klj_orders`, `klj_products`, and `klj_sessions`.
Only `klj_boxes`, `klj_box_items`, `klj_kitchen_sessions`, and `klj_print_queue`
were published. This meant the frontend's realtime subscriptions on orders,
products, and sessions never received events — updates only arrived via
20-second polling, making the app feel slow and broken.

## Fix
Add `klj_orders`, `klj_products`, and `klj_sessions` to the
`supabase_realtime` publication so all INSERT/UPDATE/DELETE events are
pushed to subscribers instantly.

## Notes
- This is idempotent: `ADD TABLE IF NOT EXISTS` prevents errors on re-run.
- No schema or policy changes — only the realtime publication membership.
*/

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='klj_orders') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE klj_orders;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='klj_products') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE klj_products;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='klj_sessions') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE klj_sessions;
  END IF;
END $$;


-- >>>>>> 20261008082946_create_kitchen_workers_table.sql
/*
# Create klj_kitchen_workers table

## Purpose
Manually manage kitchen staff names per session — independent of who is logged in.
The host types in names (e.g. "Tom", "Lisa") and marks who is currently working.
The kitchen screen uses this list for task auto-assignment.

## New Table: klj_kitchen_workers
- id (uuid, primary key)
- session_id (uuid, FK to klj_sessions)
- name (text, not null) — the staff member's name
- is_working (boolean, default false) — whether they're currently working in the kitchen
- created_at (timestamptz, default now())

## Security
- RLS enabled
- Anon + authenticated CRUD (single-tenant app, no sign-in)
*/

CREATE TABLE IF NOT EXISTS klj_kitchen_workers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES klj_sessions(id) ON DELETE CASCADE,
  name text NOT NULL,
  is_working boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE klj_kitchen_workers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_kitchen_workers" ON klj_kitchen_workers;
CREATE POLICY "anon_select_kitchen_workers" ON klj_kitchen_workers
FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_insert_kitchen_workers" ON klj_kitchen_workers;
CREATE POLICY "anon_insert_kitchen_workers" ON klj_kitchen_workers
FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "anon_update_kitchen_workers" ON klj_kitchen_workers;
CREATE POLICY "anon_update_kitchen_workers" ON klj_kitchen_workers
FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "anon_delete_kitchen_workers" ON klj_kitchen_workers;
CREATE POLICY "anon_delete_kitchen_workers" ON klj_kitchen_workers
FOR DELETE TO anon, authenticated USING (true);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='klj_kitchen_workers') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE klj_kitchen_workers;
  END IF;
END $$;


-- >>>>>> 20261011221657_add_box_discount_column.sql
-- Add discount column to klj_boxes (in euros, subtracted from box total price)
ALTER TABLE klj_boxes
  ADD COLUMN IF NOT EXISTS discount numeric(10,2) NOT NULL DEFAULT 0;


-- >>>>>> 20261013120000_push_subscriptions.sql
-- Pushabonnementen: welk toestel (host/keuken) wil meldingen bij nieuwe bestellingen,
-- ook als het scherm uit staat of de app dicht is.
CREATE TABLE IF NOT EXISTS klj_push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES klj_sessions(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('host', 'kitchen', 'waiter')),
  name text,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS klj_push_subscriptions_session_idx ON klj_push_subscriptions (session_id, role);

ALTER TABLE klj_push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_push_subscriptions" ON klj_push_subscriptions;
CREATE POLICY "anon_select_push_subscriptions" ON klj_push_subscriptions FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "anon_insert_push_subscriptions" ON klj_push_subscriptions;
CREATE POLICY "anon_insert_push_subscriptions" ON klj_push_subscriptions FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "anon_update_push_subscriptions" ON klj_push_subscriptions;
CREATE POLICY "anon_update_push_subscriptions" ON klj_push_subscriptions FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon_delete_push_subscriptions" ON klj_push_subscriptions;
CREATE POLICY "anon_delete_push_subscriptions" ON klj_push_subscriptions FOR DELETE TO anon, authenticated USING (true);

-- ============================================================
-- Uitbreidingen: inkoopprijs, eten/drank-keuken, evenement afsluiten
-- ============================================================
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

-- Enkel nog efficiënte modus, automatisch printen uit
ALTER TABLE klj_sessions ALTER COLUMN workflow_mode SET DEFAULT 'efficient';
ALTER TABLE klj_sessions ALTER COLUMN auto_print SET DEFAULT false;
UPDATE klj_sessions SET workflow_mode = 'efficient', auto_print = false;

-- Personeel kan per keuken aangeduid worden als "werkt": drank (is_working, zoals voorheen) en/of eten.
ALTER TABLE klj_kitchen_workers ADD COLUMN IF NOT EXISTS is_working_food boolean NOT NULL DEFAULT false;

-- Apart timer-geluid voor de eten-keuken (zelf te uploaden, net als het meldingsgeluid).
ALTER TABLE klj_sessions ADD COLUMN IF NOT EXISTS timer_sound_type text;
ALTER TABLE klj_sessions ADD COLUMN IF NOT EXISTS timer_sound_url text;

-- Eigen geluid voor nieuwe bestellingen in de eten-keuken (zelf te uploaden).
ALTER TABLE klj_sessions ADD COLUMN IF NOT EXISTS food_sound_type text;
ALTER TABLE klj_sessions ADD COLUMN IF NOT EXISTS food_sound_url text;
