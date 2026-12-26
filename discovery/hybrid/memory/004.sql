BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS operations(
 lane TEXT NOT NULL, due TEXT NOT NULL, kind TEXT NOT NULL,
 state TEXT NOT NULL, started TEXT, finished TEXT, details TEXT,
 PRIMARY KEY(lane,due)
);
PRAGMA user_version=4;
COMMIT;
