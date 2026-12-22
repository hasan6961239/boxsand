-- The hall's accounts, second part: suppliers and what is bought from them,
-- and damage done at an event, shared between the customer and the hall.
--
-- A supplier's invoice counts as spent on its date, paid or not. Money leaves
-- the daily register only on the day of each payment, for what was paid. A line
-- of an invoice either enters the store (a supply, into one of its places, with
-- its cost) or is an expense under a group and type (a repair, a service).

-- Who the hall buys from.
CREATE TABLE IF NOT EXISTS suppliers (
  id          TEXT PRIMARY KEY,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  phone       TEXT NOT NULL DEFAULT '',
  supplies    TEXT NOT NULL DEFAULT '',        -- what they supply, in a few words
  notes       TEXT NOT NULL DEFAULT '',
  active      INTEGER NOT NULL DEFAULT 1,      -- 0: retired (kept, with its invoices and payments)
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS suppliers_hall ON suppliers (hall_id, active);

-- An invoice from a supplier. total: the sum of its lines, in whole dinars.
CREATE TABLE IF NOT EXISTS supplier_invoices (
  id          TEXT PRIMARY KEY,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  supplier_id TEXT NOT NULL REFERENCES suppliers (id),
  number      TEXT NOT NULL DEFAULT '',        -- the supplier's own number, when it has one
  date        TEXT NOT NULL,                   -- YYYY-MM-DD, the day of the invoice
  total       INTEGER NOT NULL CHECK (total >= 0),
  note        TEXT NOT NULL DEFAULT '',
  by_name     TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL                 -- changes on every edit, so two edits never cross
);
CREATE INDEX IF NOT EXISTS supplier_invoices_hall ON supplier_invoices (hall_id, date);
CREATE INDEX IF NOT EXISTS supplier_invoices_supplier ON supplier_invoices (supplier_id, date);

-- The lines of an invoice. item_id set: a supply that entered the store, in
-- place_id, through the store movement move_id. item_id empty: an expense under
-- grp and type (a ready type's key, or the id of one the hall added).
CREATE TABLE IF NOT EXISTS supplier_invoice_lines (
  id          TEXT PRIMARY KEY,
  invoice_id  TEXT NOT NULL REFERENCES supplier_invoices (id) ON DELETE CASCADE,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  position    INTEGER NOT NULL DEFAULT 0,
  name        TEXT NOT NULL,
  qty         REAL NOT NULL CHECK (qty > 0),
  unit        TEXT NOT NULL DEFAULT '',
  unit_price  REAL NOT NULL CHECK (unit_price >= 0),
  total       INTEGER NOT NULL CHECK (total >= 0),
  item_id     TEXT REFERENCES store_items (id),
  place_id    TEXT REFERENCES store_places (id),
  move_id     TEXT,
  grp         TEXT NOT NULL DEFAULT '',
  type        TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS supplier_invoice_lines_invoice ON supplier_invoice_lines (invoice_id, position);
CREATE INDEX IF NOT EXISTS supplier_invoice_lines_hall ON supplier_invoice_lines (hall_id);

-- Money paid to a supplier, whenever and however much. invoice_id set: paid
-- for that invoice. Empty: on the supplier's account, settling the oldest first.
CREATE TABLE IF NOT EXISTS supplier_payments (
  id          TEXT PRIMARY KEY,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  supplier_id TEXT NOT NULL REFERENCES suppliers (id),
  invoice_id  TEXT REFERENCES supplier_invoices (id),
  amount      INTEGER NOT NULL CHECK (amount > 0),
  method      TEXT NOT NULL DEFAULT 'cash' CHECK (method IN ('cash', 'transfer', 'card', 'cheque', 'other')),
  date        TEXT NOT NULL,                   -- YYYY-MM-DD, the day the money left
  note        TEXT NOT NULL DEFAULT '',
  by_name     TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS supplier_payments_hall ON supplier_payments (hall_id, date);
CREATE INDEX IF NOT EXISTS supplier_payments_supplier ON supplier_payments (supplier_id, date);
CREATE INDEX IF NOT EXISTS supplier_payments_invoice ON supplier_payments (invoice_id);

-- A store movement made by an invoice's line. Its cost is counted once, with
-- the invoice, and never again as a store purchase of its own.
ALTER TABLE store_moves ADD COLUMN invoice_id TEXT;
CREATE INDEX IF NOT EXISTS store_moves_invoice ON store_moves (invoice_id);

-- Something damaged or lost at an event: its whole cost, and how much of it the
-- customer pays (on his bill). The rest is the hall's, a maintenance expense on
-- the day of the damage. Kept on the first day of a booking of several days.
CREATE TABLE IF NOT EXISTS booking_damages (
  id             TEXT PRIMARY KEY,
  hall_id        TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  booking_id     TEXT NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
  what           TEXT NOT NULL,
  cost           INTEGER NOT NULL CHECK (cost > 0),
  customer_share INTEGER NOT NULL CHECK (customer_share >= 0 AND customer_share <= cost),
  date           TEXT NOT NULL,                -- YYYY-MM-DD, one of the booking's days
  note           TEXT NOT NULL DEFAULT '',
  by_name        TEXT NOT NULL DEFAULT '',
  created_at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS booking_damages_booking ON booking_damages (booking_id);
CREATE INDEX IF NOT EXISTS booking_damages_hall ON booking_damages (hall_id, date);

-- The hall's share of a damage, written as an expense that follows the damage.
ALTER TABLE hall_expenses ADD COLUMN damage_id TEXT REFERENCES booking_damages (id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS hall_expenses_damage ON hall_expenses (damage_id);
