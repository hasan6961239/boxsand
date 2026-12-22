-- What a hall pays the app per period on the monthly and yearly plans
-- (the commission plan uses commission_pct instead).
ALTER TABLE halls ADD COLUMN plan_price INTEGER NOT NULL DEFAULT 0;

-- Amenities a hall writes in its own words, beside the fixed list (JSON array of short texts).
ALTER TABLE halls ADD COLUMN extra_amenities TEXT NOT NULL DEFAULT '[]';

-- An e-mail invited to manage a hall before that person has an account.
-- The first sign-in with that verified e-mail links the account to the hall.
CREATE TABLE IF NOT EXISTS hall_invites (
  hall_id    TEXT NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
  email      TEXT NOT NULL,
  invited_by TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (hall_id, email)
);
CREATE INDEX IF NOT EXISTS hall_invites_email ON hall_invites (email);
