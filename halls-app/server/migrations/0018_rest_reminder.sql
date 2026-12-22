-- A reminder to the customer of what is left to pay, some days before the event.

-- How many days before; each hall sets its own. 0: no reminder.
ALTER TABLE halls ADD COLUMN remind_days INTEGER NOT NULL DEFAULT 3 CHECK (remind_days BETWEEN 0 AND 30);

-- When the reminder went out (kept on the booking's first day), so it goes out once.
ALTER TABLE bookings ADD COLUMN reminded_at INTEGER;

-- Looked through every minute: only bookings still to be reminded are in it.
CREATE INDEX IF NOT EXISTS bookings_to_remind ON bookings (date) WHERE status = 'confirmed' AND reminded_at IS NULL AND user_id IS NOT NULL;
