-- فرحنا — database schema (Cloudflare D1 / SQLite).
--
-- Times of day are minutes from midnight (0..1439). A booking also stores
-- start_abs / end_abs: minutes since 2000-01-01 in hall-local time, so one
-- overlap test covers both booking modes and events that run past midnight.

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  email         TEXT,
  name          TEXT NOT NULL DEFAULT '',
  phone         TEXT,
  photo_url     TEXT,
  provider      TEXT NOT NULL,              -- google | apple | dev
  provider_sub  TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
  blocked       INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  last_seen_at  INTEGER NOT NULL
);
CREATE UNIQUE INDEX users_provider ON users (provider, provider_sub);
CREATE INDEX users_email ON users (email);

CREATE TABLE sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);

-- One row per app install, so "how many people opened the app" is known
-- even before they sign in.
CREATE TABLE devices (
  install_id   TEXT PRIMARY KEY,
  platform     TEXT NOT NULL DEFAULT '',
  app_version  TEXT NOT NULL DEFAULT '',
  user_id      TEXT REFERENCES users (id) ON DELETE SET NULL,
  push_token   TEXT,
  first_seen   INTEGER NOT NULL,
  last_seen    INTEGER NOT NULL
);
CREATE INDEX devices_user ON devices (user_id);

CREATE TABLE cities (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL,
  live      INTEGER NOT NULL DEFAULT 0,
  position  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE halls (
  id              TEXT PRIMARY KEY,
  city_id         TEXT NOT NULL REFERENCES cities (id),
  name            TEXT NOT NULL,
  area            TEXT NOT NULL DEFAULT '',
  address         TEXT NOT NULL DEFAULT '',
  audience        TEXT NOT NULL DEFAULT 'both' CHECK (audience IN ('women', 'men', 'both')),
  capacity        INTEGER NOT NULL DEFAULT 0,
  about           TEXT NOT NULL DEFAULT '',
  notes           TEXT NOT NULL DEFAULT '',
  accent          TEXT NOT NULL DEFAULT 'wine',
  amenities       TEXT NOT NULL DEFAULT '[]',   -- JSON array of amenity ids
  -- how time is sold
  booking_mode    TEXT NOT NULL DEFAULT 'periods' CHECK (booking_mode IN ('periods', 'hourly')),
  open_from       INTEGER NOT NULL DEFAULT 600,   -- hourly mode: opening window
  open_to         INTEGER NOT NULL DEFAULT 1440,
  hour_price      INTEGER NOT NULL DEFAULT 0,
  special_hour_price INTEGER NOT NULL DEFAULT 0,
  min_hours       INTEGER NOT NULL DEFAULT 3,
  special_days    TEXT NOT NULL DEFAULT '[4,5]',  -- JSON, weekdays with the special price (0 = Sunday)
  -- booking rules
  deposit         INTEGER NOT NULL DEFAULT 0,
  hold_hours      INTEGER NOT NULL DEFAULT 48,
  respond_minutes INTEGER NOT NULL DEFAULT 60,
  work_from       INTEGER NOT NULL DEFAULT 540,   -- hours in which the hall answers requests
  work_to         INTEGER NOT NULL DEFAULT 1380,
  cancellation    TEXT NOT NULL DEFAULT '',
  -- contact (shown to a customer only through the logged "reveal" action)
  phone           TEXT NOT NULL DEFAULT '',
  whatsapp        TEXT,
  -- visibility and business
  published       INTEGER NOT NULL DEFAULT 0,
  featured        INTEGER NOT NULL DEFAULT 0,
  plan            TEXT NOT NULL DEFAULT 'trial' CHECK (plan IN ('trial', 'monthly', 'yearly', 'commission', 'suspended')),
  plan_until      TEXT,
  commission_pct  REAL NOT NULL DEFAULT 0,
  rating_sum      INTEGER NOT NULL DEFAULT 0,
  rating_count    INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL
);
CREATE INDEX halls_city ON halls (city_id, published);

CREATE TABLE hall_members (
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (hall_id, user_id)
);
CREATE INDEX hall_members_user ON hall_members (user_id);

CREATE TABLE hall_periods (
  id             TEXT PRIMARY KEY,
  hall_id        TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  start_min      INTEGER NOT NULL,
  end_min        INTEGER NOT NULL,            -- <= start_min means it ends after midnight
  price          INTEGER NOT NULL,
  special_price  INTEGER NOT NULL,
  position       INTEGER NOT NULL DEFAULT 0,
  -- Periods are retired, not deleted, so old bookings keep pointing at them.
  active         INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX hall_periods_hall ON hall_periods (hall_id);

CREATE TABLE hall_photos (
  id        TEXT PRIMARY KEY,
  hall_id   TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  file_key  TEXT NOT NULL,
  position  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX hall_photos_hall ON hall_photos (hall_id);

CREATE TABLE hall_payment_methods (
  id        TEXT PRIMARY KEY,
  hall_id   TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  kind      TEXT NOT NULL CHECK (kind IN ('bank', 'wallet')),
  provider  TEXT NOT NULL,
  holder    TEXT NOT NULL,
  number    TEXT NOT NULL,
  position  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX hall_payment_methods_hall ON hall_payment_methods (hall_id);

CREATE TABLE bookings (
  id              TEXT PRIMARY KEY,
  code            TEXT NOT NULL UNIQUE,
  hall_id         TEXT NOT NULL REFERENCES halls (id),
  user_id         TEXT REFERENCES users (id) ON DELETE SET NULL,   -- null: typed in by the hall, or account deleted
  date            TEXT NOT NULL,                                   -- YYYY-MM-DD, the day the event starts
  period_id       TEXT REFERENCES hall_periods (id),               -- null in hourly mode
  slot_label      TEXT NOT NULL DEFAULT '',                        -- period name as it was when booked
  start_min       INTEGER NOT NULL,
  end_min         INTEGER NOT NULL,
  start_abs       INTEGER NOT NULL,
  end_abs         INTEGER NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('tentative', 'review', 'confirmed', 'rejected', 'cancelled', 'expired')),
  closed_by       TEXT CHECK (closed_by IN ('customer', 'hall', 'system')),
  event_type      TEXT NOT NULL DEFAULT '',
  guests          INTEGER NOT NULL DEFAULT 0,
  customer_name   TEXT NOT NULL,
  customer_phone  TEXT NOT NULL,
  notes           TEXT,
  price           INTEGER NOT NULL,
  deposit         INTEGER NOT NULL,
  source          TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'manual')),
  created_at      INTEGER NOT NULL,
  expires_at      INTEGER,                    -- tentative: when the unpaid hold lapses
  respond_by      INTEGER,                    -- review: when the hall's time to answer runs out
  receipt_ref     TEXT,
  receipt_key     TEXT,
  receipt_method  TEXT,
  receipt_at      INTEGER,
  decision_note   TEXT,
  -- A deposit was sent and the booking did not go through: the hall owes it back.
  refund_due      INTEGER NOT NULL DEFAULT 0,
  refunded_at     INTEGER,
  rating          INTEGER CHECK (rating BETWEEN 1 AND 5)
);
-- A period belongs to one live booking per day. (Hourly bookings are guarded
-- by the overlap test inside the insert statement.)
CREATE UNIQUE INDEX bookings_one_live_per_period
  ON bookings (hall_id, date, period_id)
  WHERE period_id IS NOT NULL AND status IN ('tentative', 'review', 'confirmed');
CREATE INDEX bookings_hall_time ON bookings (hall_id, start_abs);
CREATE INDEX bookings_hall_date ON bookings (hall_id, date);
CREATE INDEX bookings_user ON bookings (user_id, date);
CREATE INDEX bookings_holds ON bookings (status, expires_at);
CREATE INDEX bookings_respond ON bookings (status, respond_by);

-- Days (or single periods) the hall closed by hand.
CREATE TABLE blocks (
  id          TEXT PRIMARY KEY,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  date        TEXT NOT NULL,
  period_id   TEXT REFERENCES hall_periods (id) ON DELETE CASCADE,   -- null: the whole day
  reason      TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX blocks_hall_date ON blocks (hall_id, date);

CREATE TABLE favorites (
  user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (user_id, hall_id)
);

CREATE TABLE notices (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind        TEXT NOT NULL DEFAULT 'info',     -- info | ring (needs the hall's answer)
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  booking_id  TEXT,
  read        INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);
CREATE INDEX notices_user ON notices (user_id, created_at);

-- Every time a customer reveals a hall's number or taps call / WhatsApp.
CREATE TABLE contact_events (
  id          TEXT PRIMARY KEY,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  user_id     TEXT REFERENCES users (id) ON DELETE SET NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('reveal', 'call', 'whatsapp')),
  booking_id  TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX contact_events_hall ON contact_events (hall_id, created_at);

-- What staff and owners changed, for sorting out disputes.
CREATE TABLE audit_log (
  id          TEXT PRIMARY KEY,
  actor_id    TEXT,
  action      TEXT NOT NULL,
  target      TEXT NOT NULL DEFAULT '',
  detail      TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
);
CREATE INDEX audit_log_time ON audit_log (created_at);

INSERT INTO cities (id, name, live, position) VALUES
  ('misrata', 'مصراتة', 1, 1),
  ('tripoli', 'طرابلس', 0, 2),
  ('benghazi', 'بنغازي', 0, 3),
  ('zliten', 'زليتن', 0, 4);
