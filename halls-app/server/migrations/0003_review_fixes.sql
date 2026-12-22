-- Changes that came out of the security review before the first deployment.

-- A phone gets an account's notifications only while the session it
-- registered with is alive (the same hash the sessions table keeps).
ALTER TABLE devices ADD COLUMN session_hash TEXT;
CREATE INDEX IF NOT EXISTS devices_session ON devices (session_hash);

-- Set on admins who got the role from ADMIN_EMAILS, so that taking an address
-- off that list takes the role away. Admins made by hand in the dashboard keep 0.
ALTER TABLE users ADD COLUMN admin_by_env INTEGER NOT NULL DEFAULT 0;

-- The actor's e-mail as it was when the row was written: a later rename or a
-- deleted account cannot blur who did what.
ALTER TABLE audit_log ADD COLUMN actor_email TEXT;

-- A booking's receipt photo is one stored file, replaced on re-upload; both
-- the uploads and the times a receipt is sent to the hall are counted and capped.
ALTER TABLE bookings ADD COLUMN receipt_uploads INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bookings ADD COLUMN receipt_sends INTEGER NOT NULL DEFAULT 0;

-- Gallery uploads of a hall on one day (the date in the halls' time zone).
ALTER TABLE halls ADD COLUMN photo_uploads INTEGER NOT NULL DEFAULT 0;
ALTER TABLE halls ADD COLUMN photo_uploads_day TEXT NOT NULL DEFAULT '';

-- "What did this account open lately": the limits on revealing hall numbers.
CREATE INDEX IF NOT EXISTS contact_events_user ON contact_events (user_id, created_at);

-- Bookings left behind by deleted accounts that still carry a name and phone.
-- The every-minute sweep looks for old ones; this keeps that look-up tiny.
CREATE INDEX IF NOT EXISTS bookings_detached ON bookings (date)
  WHERE user_id IS NULL AND source = 'app' AND customer_phone != '';
