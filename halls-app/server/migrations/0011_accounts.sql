-- The hall's own accounts (part of its system, with the 'accounts' permission).
--
-- A booking's bill is worked out, not stored: the rent of its days, the food
-- sold to the customer (booking_food), and the extras or discounts below. What
-- the customer paid is the deposit (from the booking itself, once confirmed),
-- plus the payments below, less what was given back.

-- Money a customer paid after the deposit, and money given back to them. On the
-- first day of a multi-day booking, which holds the whole booking's account.
CREATE TABLE IF NOT EXISTS booking_payments (
  id          TEXT PRIMARY KEY,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  booking_id  TEXT NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('in', 'refund')),
  amount      INTEGER NOT NULL CHECK (amount > 0),
  method      TEXT NOT NULL DEFAULT 'cash' CHECK (method IN ('cash', 'transfer', 'card', 'cheque', 'other')),
  date        TEXT NOT NULL,                -- YYYY-MM-DD, the day the money changed hands
  note        TEXT NOT NULL DEFAULT '',
  by_name     TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS booking_payments_booking ON booking_payments (booking_id);
CREATE INDEX IF NOT EXISTS booking_payments_hall ON booking_payments (hall_id, date);

-- Added to a booking's bill (decoration, sound, an extra hour, a cancellation
-- fee) or taken off it (a discount: a negative amount).
CREATE TABLE IF NOT EXISTS booking_charges (
  id          TEXT PRIMARY KEY,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  booking_id  TEXT NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
  label       TEXT NOT NULL,
  amount      INTEGER NOT NULL CHECK (amount != 0),
  by_name     TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS booking_charges_booking ON booking_charges (booking_id);

-- What the hall spends that is not already counted elsewhere: bills, repairs,
-- caterers, rent… (Wages marked paid in attendance, and store purchases with
-- the amount paid, are counted from their own records.)
CREATE TABLE IF NOT EXISTS hall_expenses (
  id          TEXT PRIMARY KEY,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  category    TEXT NOT NULL CHECK (category IN ('food', 'supplies', 'utilities', 'maintenance', 'rent', 'wages', 'marketing', 'other')),
  amount      INTEGER NOT NULL CHECK (amount > 0),
  date        TEXT NOT NULL,
  party       TEXT NOT NULL DEFAULT '',     -- who was paid
  note        TEXT NOT NULL DEFAULT '',
  booking_id  TEXT REFERENCES bookings (id) ON DELETE SET NULL,
  by_name     TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS hall_expenses_hall ON hall_expenses (hall_id, date);

-- The terms printed under a booking's invoice, as its contract.
ALTER TABLE halls ADD COLUMN contract_terms TEXT NOT NULL DEFAULT '';

-- When the hall had the deposit and confirmed the booking. A deposit stays in a
-- booking's account once it came, even if the booking is cancelled later, until
-- the hall records giving it back. Bookings confirmed before this column keep
-- null, and count as paid while they are confirmed.
ALTER TABLE bookings ADD COLUMN confirmed_at INTEGER;
