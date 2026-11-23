-- Add start and end street address columns to trips
ALTER TABLE trips ADD COLUMN start_address TEXT;
ALTER TABLE trips ADD COLUMN end_address TEXT;
