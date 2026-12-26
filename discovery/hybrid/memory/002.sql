BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS market_views(
 id TEXT PRIMARY KEY, day TEXT NOT NULL UNIQUE, cutoff TEXT NOT NULL, recorded TEXT NOT NULL,
 previous TEXT REFERENCES market_views(id), body TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS market_actions(
 id TEXT PRIMARY KEY, view_id TEXT NOT NULL REFERENCES market_views(id),
 kind TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'ready'
);
PRAGMA user_version=2;
COMMIT;
