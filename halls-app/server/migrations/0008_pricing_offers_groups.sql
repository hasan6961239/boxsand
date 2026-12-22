-- What each hall may use (set by the developers) and what its owner has turned
-- on, as JSON: {"eventPricing": true, "offers": true, "multiDay": true, "erp": true}.
-- A feature works when the developers allow it (allowed unless set to false)
-- and the owner has turned it on.
ALTER TABLE halls ADD COLUMN features TEXT NOT NULL DEFAULT '{}';
ALTER TABLE halls ADD COLUMN options TEXT NOT NULL DEFAULT '{}';

-- A period can be switched off without deleting it (morning only, evening only…).
ALTER TABLE hall_periods ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1;

-- Occasions a hall prices separately: wedding, engagement, graduation…
CREATE TABLE IF NOT EXISTS hall_event_types (
  id        TEXT PRIMARY KEY,
  hall_id   TEXT NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  position  INTEGER NOT NULL DEFAULT 0,
  active    INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS hall_event_types_hall ON hall_event_types (hall_id, position);

-- The price of each occasion in each period ('' = by the hour, per hour).
CREATE TABLE IF NOT EXISTS hall_event_prices (
  hall_id        TEXT NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
  event_type_id  TEXT NOT NULL REFERENCES hall_event_types(id) ON DELETE CASCADE,
  period_id      TEXT NOT NULL DEFAULT '',
  price          INTEGER NOT NULL,
  special_price  INTEGER NOT NULL,
  PRIMARY KEY (hall_id, event_type_id, period_id)
);

-- Offers: a set price, a percentage off or an amount off, for a range of
-- dates, optionally only some weekdays, one period or one occasion.
CREATE TABLE IF NOT EXISTS hall_offers (
  id             TEXT PRIMARY KEY,
  hall_id        TEXT NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
  title          TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('price', 'percent', 'amount')),
  value          INTEGER NOT NULL,
  date_from      TEXT NOT NULL,
  date_to        TEXT NOT NULL,
  weekdays       TEXT,
  period_id      TEXT,
  event_type_id  TEXT,
  active         INTEGER NOT NULL DEFAULT 1,
  created_at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS hall_offers_hall ON hall_offers (hall_id, date_to);

-- Several days booked together: one row per day, sharing a group id. The
-- receipt, the hall's answer and a cancellation apply to the whole group.
ALTER TABLE bookings ADD COLUMN group_id TEXT;
CREATE INDEX IF NOT EXISTS bookings_group ON bookings (group_id);
-- The occasion chosen, the price before any offer, and the offer applied.
ALTER TABLE bookings ADD COLUMN event_type_id TEXT;
ALTER TABLE bookings ADD COLUMN list_price INTEGER;
ALTER TABLE bookings ADD COLUMN offer_id TEXT;
