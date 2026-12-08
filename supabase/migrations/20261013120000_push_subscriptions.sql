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
