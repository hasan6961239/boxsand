-- The booking card, on the halls' web page: the two people who answer for an
-- event, how money paid by transfer came, what the customer asks of the hall,
-- what they bring to the hall and take back, and the work orders sent to the
-- hall's supervisor. Also each account's look of the web page.

-- Who answers for the event besides the customer. Kept on every day of a booking.
ALTER TABLE bookings ADD COLUMN contact1_name TEXT NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN contact1_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN contact2_name TEXT NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN contact2_phone TEXT NOT NULL DEFAULT '';

-- A transfer: the bank it came from, the bank it went to, its reference. Its day is the payment's day.
ALTER TABLE booking_payments ADD COLUMN bank_from TEXT NOT NULL DEFAULT '';
ALTER TABLE booking_payments ADD COLUMN bank_to TEXT NOT NULL DEFAULT '';
ALTER TABLE booking_payments ADD COLUMN reference TEXT NOT NULL DEFAULT '';

-- What the customer asks of the hall besides the food (extra chairs, decoration, a screen…), on the bill.
CREATE TABLE booking_requirements (
  id TEXT PRIMARY KEY,
  hall_id TEXT NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
  -- The booking's first day, for a booking of several days.
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL CHECK (price >= 0),
  note TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0,
  by_name TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX booking_requirements_booking ON booking_requirements (booking_id, position);

-- Things the customer hands over to the hall for the event ('in'), and their return ('out').
CREATE TABLE goods_handovers (
  id TEXT PRIMARY KEY,
  hall_id TEXT NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('in', 'out')),
  -- in: who brought them for the customer; out: who took them back for the customer.
  person_name TEXT NOT NULL DEFAULT '',
  person_role TEXT NOT NULL DEFAULT '',
  person_phone TEXT NOT NULL DEFAULT '',
  -- out: who gave them back for the hall.
  staff_name TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  by_name TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX goods_handovers_booking ON goods_handovers (booking_id, created_at);

CREATE TABLE goods_lines (
  id TEXT PRIMARY KEY,
  hall_id TEXT NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  handover_id TEXT NOT NULL REFERENCES goods_handovers(id) ON DELETE CASCADE,
  -- A line given back names the line received.
  item_id TEXT REFERENCES goods_lines(id),
  name TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX goods_lines_handover ON goods_lines (handover_id);
CREATE INDEX goods_lines_item ON goods_lines (item_id);

-- A work order to the hall's supervisor, numbered in each hall.
CREATE TABLE work_orders (
  id TEXT PRIMARY KEY,
  hall_id TEXT NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  supervisor TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  by_name TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX work_orders_booking ON work_orders (booking_id, created_at);
CREATE UNIQUE INDEX work_orders_number ON work_orders (hall_id, number);

-- The look this account chose for the halls' web page ('' = the default).
ALTER TABLE users ADD COLUMN ui_theme TEXT NOT NULL DEFAULT '';
