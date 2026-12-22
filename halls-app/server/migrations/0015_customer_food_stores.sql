-- Food the customer brings, and a store in more than one place.
--
-- In most events the customer brings the food and drinks; the hall's kitchen
-- only prepares and serves them (plating, heating, serving), and that is part
-- of the hall's price. Food from the hall (its own kitchen or a caterer, with
-- prices and costs) stays the other choice for an event.

-- Where an event's food comes from: 'customer' (what he brings, customer_food)
-- or 'hall' (from the hall's menu, booking_food, on the bill).
ALTER TABLE bookings ADD COLUMN food_source TEXT NOT NULL DEFAULT 'customer' CHECK (food_source IN ('customer', 'hall'));
-- Events already given food from the hall keep it.
UPDATE bookings SET food_source = 'hall' WHERE id IN (SELECT booking_id FROM booking_food);

-- What the customer brings for his event, and when it comes and goes out.
-- No price and no cost: preparing and serving it is in the hall's price.
CREATE TABLE IF NOT EXISTS customer_food (
  id          TEXT PRIMARY KEY,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  booking_id  TEXT NOT NULL REFERENCES bookings (id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  qty         REAL,                            -- NULL: not counted (a cake, "the sweets")
  unit        TEXT NOT NULL DEFAULT '',        -- صينية، قطعة، كرتونة… as the customer counts it
  note        TEXT NOT NULL DEFAULT '',
  arrive_min  INTEGER,                         -- when it should reach the hall, minutes of the day
  serve_min   INTEGER,                         -- when it goes out to the guests
  status      TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'arrived', 'served')),
  arrived_at  INTEGER,
  served_at   INTEGER,
  by_name     TEXT NOT NULL DEFAULT '',        -- who wrote it in, then who marked it come or served
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS customer_food_booking ON customer_food (booking_id);
CREATE INDEX IF NOT EXISTS customer_food_hall ON customer_food (hall_id);

-- The places a hall keeps supplies in: the kitchen's store, the one outside…
-- Every hall has a main one, 'main-' and the hall's id, which is never retired.
CREATE TABLE IF NOT EXISTS store_places (
  id          TEXT PRIMARY KEY,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  position    INTEGER NOT NULL DEFAULT 0,
  active      INTEGER NOT NULL DEFAULT 1,      -- 0: retired (empty, kept for the history)
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS store_places_hall ON store_places (hall_id, active);
INSERT OR IGNORE INTO store_places (id, hall_id, name, position, active, created_at)
  SELECT 'main-' || id, id, 'المخزن الرئيسي', 0, 1, created_at FROM halls;

-- How much of each supply is in each place. store_items.qty stays the total
-- over all places, so older apps that know one store keep working.
CREATE TABLE IF NOT EXISTS store_stock (
  item_id     TEXT NOT NULL REFERENCES store_items (id) ON DELETE CASCADE,
  place_id    TEXT NOT NULL REFERENCES store_places (id) ON DELETE CASCADE,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  qty         REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (item_id, place_id)
);
CREATE INDEX IF NOT EXISTS store_stock_hall ON store_stock (hall_id);
CREATE INDEX IF NOT EXISTS store_stock_place ON store_stock (place_id);
-- What is in the store now is in the main place.
INSERT OR IGNORE INTO store_stock (item_id, place_id, hall_id, qty)
  SELECT id, 'main-' || hall_id, hall_id, qty FROM store_items;

-- Which place each movement in or out was in.
ALTER TABLE store_moves ADD COLUMN place_id TEXT REFERENCES store_places (id);
UPDATE store_moves SET place_id = 'main-' || hall_id WHERE place_id IS NULL;
CREATE INDEX IF NOT EXISTS store_moves_place ON store_moves (place_id, date);

-- Supplies carried from one place to another: the total does not change.
CREATE TABLE IF NOT EXISTS store_transfers (
  id          TEXT PRIMARY KEY,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  item_id     TEXT NOT NULL REFERENCES store_items (id) ON DELETE CASCADE,
  from_place  TEXT NOT NULL REFERENCES store_places (id),
  to_place    TEXT NOT NULL REFERENCES store_places (id),
  qty         REAL NOT NULL,
  date        TEXT NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  by_name     TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS store_transfers_hall ON store_transfers (hall_id, date);
CREATE INDEX IF NOT EXISTS store_transfers_item ON store_transfers (item_id, date);
