-- Food and hospitality, part of a hall's internal system: what it serves and
-- for how much, who makes it (its own kitchen or an outside caterer), what each
-- event gets and when it comes and goes out, and the store of supplies.

-- Outside caterers a hall orders food from.
CREATE TABLE IF NOT EXISTS hall_caterers (
  id          TEXT PRIMARY KEY,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  phone       TEXT,
  notes       TEXT NOT NULL DEFAULT '',
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS hall_caterers_hall ON hall_caterers (hall_id);

-- The hall's menu. caterer_id NULL: made in the hall's own kitchen.
CREATE TABLE IF NOT EXISTS menu_items (
  id          TEXT PRIMARY KEY,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  category    TEXT NOT NULL DEFAULT 'main',    -- main, starter, sweets, drinks, hospitality, other
  unit        TEXT NOT NULL DEFAULT 'person',  -- person, tray, piece, kg, event
  price       INTEGER NOT NULL DEFAULT 0,      -- dinars for one unit, as the customer pays
  cost        INTEGER NOT NULL DEFAULT 0,      -- dinars for one unit, as the hall pays (kitchen or caterer)
  caterer_id  TEXT REFERENCES hall_caterers (id),
  public      INTEGER NOT NULL DEFAULT 0,      -- 1: shown with its price on the hall's page
  active      INTEGER NOT NULL DEFAULT 1,
  position    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS menu_items_hall ON menu_items (hall_id, active);

-- What one booking is served. Name, unit and prices are copied from the menu
-- when added, so changing the menu later does not change an event already set.
CREATE TABLE IF NOT EXISTS booking_food (
  id          TEXT PRIMARY KEY,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  booking_id  TEXT NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
  item_id     TEXT REFERENCES menu_items (id) ON DELETE SET NULL,
  name        TEXT NOT NULL,
  category    TEXT NOT NULL DEFAULT 'main',
  unit        TEXT NOT NULL DEFAULT 'person',
  qty         INTEGER NOT NULL DEFAULT 1,
  price       INTEGER NOT NULL DEFAULT 0,
  cost        INTEGER NOT NULL DEFAULT 0,
  caterer_id  TEXT REFERENCES hall_caterers (id),
  arrive_min  INTEGER,                         -- when it should be ready or arrive, minutes of the day
  serve_min   INTEGER,                         -- when it goes out to the guests
  status      TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'arrived', 'served')),
  arrived_at  INTEGER,
  served_at   INTEGER,
  note        TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS booking_food_booking ON booking_food (booking_id);
CREATE INDEX IF NOT EXISTS booking_food_hall ON booking_food (hall_id);

-- How many guests really came, and what the kitchen should know about the event.
ALTER TABLE bookings ADD COLUMN guests_actual INTEGER;
ALTER TABLE bookings ADD COLUMN food_notes TEXT NOT NULL DEFAULT '';

-- The store: supplies and how much of each is in it now.
CREATE TABLE IF NOT EXISTS store_items (
  id          TEXT PRIMARY KEY,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  unit        TEXT NOT NULL DEFAULT '',        -- كيلو، لتر، كرتونة… as the hall counts it
  qty         REAL NOT NULL DEFAULT 0,
  min_qty     REAL NOT NULL DEFAULT 0,         -- below this, the store asks for more
  notes       TEXT NOT NULL DEFAULT '',
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS store_items_hall ON store_items (hall_id, active);

-- Every time something comes into the store or goes out of it.
CREATE TABLE IF NOT EXISTS store_moves (
  id          TEXT PRIMARY KEY,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  item_id     TEXT NOT NULL REFERENCES store_items (id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('in', 'out')),
  qty         REAL NOT NULL,
  cost        INTEGER,                         -- dinars paid for what came in
  party       TEXT NOT NULL DEFAULT '',        -- who it came from, or who took it
  booking_id  TEXT REFERENCES bookings (id) ON DELETE SET NULL,
  date        TEXT NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  by_name     TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS store_moves_hall ON store_moves (hall_id, date);
CREATE INDEX IF NOT EXISTS store_moves_item ON store_moves (item_id, date);
