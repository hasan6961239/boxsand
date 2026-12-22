-- The media type of the receipt stored for a booking (image/jpeg, image/png,
-- image/webp or application/pdf). NULL for receipts sent before files could be PDFs: photos.
ALTER TABLE bookings ADD COLUMN receipt_file TEXT;

-- Subscription money the app received from halls, as the developers record it.
-- The hall's name is kept as it was, so the log survives a hall being deleted.
CREATE TABLE IF NOT EXISTS plan_payments (
  id          TEXT PRIMARY KEY,
  hall_id     TEXT REFERENCES halls(id) ON DELETE SET NULL,
  hall_name   TEXT NOT NULL,
  plan        TEXT NOT NULL,
  amount      INTEGER NOT NULL DEFAULT 0,
  from_date   TEXT,
  until_date  TEXT,
  note        TEXT NOT NULL DEFAULT '',
  created_by  TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS plan_payments_time ON plan_payments (created_at);
CREATE INDEX IF NOT EXISTS plan_payments_hall ON plan_payments (hall_id, created_at);

-- Settings the developers change from the dashboard without a new app build
-- (the support contacts, for one). Values are JSON.
CREATE TABLE IF NOT EXISTS app_settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_at  INTEGER NOT NULL
);

-- Messages the developers sent to many accounts at once, and to whom.
CREATE TABLE IF NOT EXISTS broadcasts (
  id          TEXT PRIMARY KEY,
  audience    TEXT NOT NULL,     -- all | customers | owners
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  sent        INTEGER NOT NULL DEFAULT 0,
  created_by  TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS broadcasts_time ON broadcasts (created_at);
