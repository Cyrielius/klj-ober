/*
# Add is_working column to klj_kitchen_sessions + assigned_to to order items

1. klj_kitchen_sessions: add is_working boolean (for task auto-assignment)
2. Notes: The assigned_to field on order items is stored inside the jsonb items array,
   so no schema change needed for that.
*/

ALTER TABLE klj_kitchen_sessions ADD COLUMN IF NOT EXISTS is_working boolean NOT NULL DEFAULT false;
