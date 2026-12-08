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

ALTER PUBLICATION supabase_realtime ADD TABLE klj_kitchen_workers;
