-- Make efficient mode the default for new sessions and upgrade sessions that still use print-short.
-- Other explicitly selected modes (such as speedy) remain unchanged.
ALTER TABLE public.klj_sessions
  ALTER COLUMN workflow_mode SET DEFAULT 'efficient';

UPDATE public.klj_sessions
SET workflow_mode = 'efficient'
WHERE workflow_mode = 'print-short';
