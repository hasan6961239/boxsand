-- Fixes to rules that contradicted each other.

-- An occasion may ask for its own least deposit; NULL: the hall's.
ALTER TABLE hall_event_types ADD COLUMN deposit INTEGER CHECK (deposit IS NULL OR deposit > 0);

-- 1: the customer sent a receipt, but the hall says the money never came. Nothing is owed back then.
ALTER TABLE bookings ADD COLUMN deposit_missing INTEGER NOT NULL DEFAULT 0;
