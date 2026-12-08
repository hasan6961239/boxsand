-- Verification codes sent by SMS (through Resala) to confirm a phone number:
-- when an account is made, and when a forgotten password is replaced. Only a
-- hash of the code is kept; a code lives ten minutes and allows five tries.
CREATE TABLE IF NOT EXISTS phone_codes (
  phone       TEXT NOT NULL,
  purpose     TEXT NOT NULL,      -- register | reset
  code_hash   TEXT NOT NULL,
  expires_at  INTEGER NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  sent_at     INTEGER NOT NULL,
  PRIMARY KEY (phone, purpose)
);

-- Messages sent per day, so a fault or an abuse cannot spend all the credit.
CREATE TABLE IF NOT EXISTS sms_daily (
  day   TEXT PRIMARY KEY,
  sent  INTEGER NOT NULL DEFAULT 0
);
