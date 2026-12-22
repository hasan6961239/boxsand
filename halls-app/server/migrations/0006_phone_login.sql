-- Sign-in with a Libyan phone number and a password (provider 'phone', provider_sub
-- the number as 09XXXXXXXX). The column holds "pbkdf2-sha256$<rounds>$<salt>$<hash>",
-- never the password. NULL for accounts that sign in with Google or Apple.
ALTER TABLE users ADD COLUMN password_hash TEXT;

-- Failed sign-ins and sign-ups per phone number and per network address, in a
-- sliding window, so passwords cannot be guessed at speed.
CREATE TABLE IF NOT EXISTS auth_attempts (
  key           TEXT PRIMARY KEY,
  failures      INTEGER NOT NULL DEFAULT 0,
  window_start  INTEGER NOT NULL
);
