-- Enkel nog de efficiënte werkmodus; automatisch printen staat altijd uit.
-- De kolommen blijven bestaan (zo breekt er niets bij oudere data), maar de app gebruikt ze niet meer.
ALTER TABLE klj_sessions ALTER COLUMN workflow_mode SET DEFAULT 'efficient';
ALTER TABLE klj_sessions ALTER COLUMN auto_print SET DEFAULT false;
UPDATE klj_sessions SET workflow_mode = 'efficient', auto_print = false;
