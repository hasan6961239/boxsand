-- Browser sign-in in progress. A row lives for a few minutes: from the moment
-- the app opens Google's page until it trades the returned code for a session.
CREATE TABLE auth_flows (
  id          TEXT PRIMARY KEY,           -- the OAuth "state"
  nonce       TEXT NOT NULL,              -- must come back inside Google's ID token
  challenge   TEXT NOT NULL,              -- SHA-256 of a secret only the app that started the flow holds
  return_to   TEXT NOT NULL,
  grant_code  TEXT UNIQUE,                -- one-time code handed to the app after Google answers
  user_id     TEXT REFERENCES users (id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL
);
CREATE INDEX auth_flows_time ON auth_flows (created_at);
