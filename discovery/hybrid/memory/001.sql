-- Private research only. Portfolio and trading ledgers are never attached.
CREATE TABLE IF NOT EXISTS paths(
 id TEXT PRIMARY KEY, symbol TEXT NOT NULL, issuer TEXT NOT NULL, product TEXT NOT NULL,
 opened TEXT NOT NULL, seed TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS jobs(
 id TEXT PRIMARY KEY, path TEXT NOT NULL, kind TEXT NOT NULL, input TEXT NOT NULL,
 priority INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'ready', lease INTEGER, owner TEXT, detail TEXT
);
CREATE TABLE IF NOT EXISTS calls(
 id TEXT PRIMARY KEY, day TEXT NOT NULL, kind TEXT NOT NULL, task TEXT NOT NULL,
 status TEXT NOT NULL, usage TEXT, started INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS revisions(
 seq INTEGER PRIMARY KEY, path TEXT NOT NULL REFERENCES paths(id), parent INTEGER REFERENCES revisions(seq),
 job TEXT UNIQUE NOT NULL, recorded TEXT NOT NULL, snapshot TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS latest ON revisions(path,seq);
CREATE TABLE IF NOT EXISTS sources(
 path TEXT NOT NULL, id TEXT NOT NULL, origin TEXT NOT NULL, published TEXT NOT NULL,
 observed TEXT NOT NULL, doc TEXT NOT NULL, PRIMARY KEY(path,id)
);
PRAGMA user_version=1;
