-- A hall's own employees, kept by its owner: waiters, kitchen, reception,
-- cleaning, guards… Every one is a record; those who use the app also get an
-- account (users.provider = 'staff', provider_sub = the username) that only
-- reaches this hall, and only what `perms` allows.
CREATE TABLE IF NOT EXISTS hall_staff (
  id          TEXT PRIMARY KEY,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  phone       TEXT,
  job         TEXT NOT NULL DEFAULT 'other',
  user_id     TEXT UNIQUE REFERENCES users (id) ON DELETE SET NULL,
  perms       TEXT NOT NULL DEFAULT '[]',   -- JSON list: bookings, decide, manual, settings, staff…
  wage        INTEGER NOT NULL DEFAULT 0,   -- dinars for one event, the default for each new shift
  active      INTEGER NOT NULL DEFAULT 1,   -- 0: stopped; the account cannot sign in
  notes       TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS hall_staff_hall ON hall_staff (hall_id, active);

-- Who works which day: on a booking (its date), or a day of work with no
-- booking (cleaning, setting up). Attendance is marked on the same row.
CREATE TABLE IF NOT EXISTS staff_shifts (
  id          TEXT PRIMARY KEY,
  hall_id     TEXT NOT NULL REFERENCES halls (id) ON DELETE CASCADE,
  staff_id    TEXT NOT NULL REFERENCES hall_staff (id) ON DELETE CASCADE,
  booking_id  TEXT REFERENCES bookings (id) ON DELETE SET NULL,
  date        TEXT NOT NULL,
  task        TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'present', 'late', 'absent')),
  check_in    INTEGER,
  check_out   INTEGER,
  wage        INTEGER NOT NULL DEFAULT 0,
  paid        INTEGER NOT NULL DEFAULT 0,
  note        TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS staff_shifts_hall ON staff_shifts (hall_id, date);
CREATE INDEX IF NOT EXISTS staff_shifts_staff ON staff_shifts (staff_id, date);
CREATE INDEX IF NOT EXISTS staff_shifts_booking ON staff_shifts (booking_id);
