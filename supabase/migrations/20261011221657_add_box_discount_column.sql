-- Add discount column to klj_boxes (in euros, subtracted from box total price)
ALTER TABLE klj_boxes
  ADD COLUMN IF NOT EXISTS discount numeric(10,2) NOT NULL DEFAULT 0;
