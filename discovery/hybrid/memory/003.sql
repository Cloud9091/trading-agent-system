BEGIN IMMEDIATE;
-- Append-only observations. A new version points at the specific observation it changes.
CREATE TABLE IF NOT EXISTS signals(
 id TEXT PRIMARY KEY, origin TEXT NOT NULL, prior TEXT UNIQUE REFERENCES signals(id),
 observed TEXT NOT NULL, risk INTEGER NOT NULL, body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS by_origin ON signals(origin);
CREATE VIEW IF NOT EXISTS latest_signals AS
 SELECT s.* FROM signals s WHERE NOT EXISTS (SELECT 1 FROM signals n WHERE n.prior=s.id);
CREATE TABLE IF NOT EXISTS pulses(cut TEXT PRIMARY KEY, body TEXT NOT NULL);
PRAGMA user_version=3;
COMMIT;
