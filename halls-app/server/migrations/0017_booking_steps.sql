-- Booking step by step in the customers' app.

-- Who the guests are: 'men' or 'women'. Empty for bookings made before this was asked, or typed in by the hall.
ALTER TABLE bookings ADD COLUMN guests_kind TEXT NOT NULL DEFAULT '' CHECK (guests_kind IN ('', 'men', 'women'));

-- An occasion the hall has no price for. The customer writes what it is and
-- asks; the hall answers with a price (or declines); the customer then books
-- at that price. A request keeps no date: the time is taken only by the booking.
CREATE TABLE IF NOT EXISTS price_requests (
  id              TEXT PRIMARY KEY,
  hall_id         TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  user_id         TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  date            TEXT NOT NULL,                 -- YYYY-MM-DD
  period_id       TEXT REFERENCES hall_periods (id),   -- NULL: booked by the hour
  from_min        INTEGER,                       -- the hours asked for, when by the hour
  to_min          INTEGER,
  slot_label      TEXT NOT NULL DEFAULT '',      -- the period's name and hours as they were when asked
  start_min       INTEGER NOT NULL,
  end_min         INTEGER NOT NULL,
  event_name      TEXT NOT NULL,                 -- the occasion, in the customer's words
  guests          INTEGER NOT NULL DEFAULT 0,
  guests_kind     TEXT NOT NULL DEFAULT '' CHECK (guests_kind IN ('', 'men', 'women')),
  customer_name   TEXT NOT NULL,
  customer_phone  TEXT NOT NULL,
  notes           TEXT,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'priced', 'declined', 'booked', 'cancelled')),
  price           INTEGER,                       -- the hall's answer, in dinars
  answer_note     TEXT NOT NULL DEFAULT '',
  answered_by     TEXT NOT NULL DEFAULT '',
  answered_at     INTEGER,
  booking_id      TEXT,                          -- the booking made from it
  created_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS price_requests_hall ON price_requests (hall_id, status, created_at);
CREATE INDEX IF NOT EXISTS price_requests_user ON price_requests (user_id, created_at);

-- A notice about a price request opens it, as one about a booking opens the booking.
ALTER TABLE notices ADD COLUMN request_id TEXT;
