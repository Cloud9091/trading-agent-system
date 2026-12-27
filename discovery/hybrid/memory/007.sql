BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS idea_runs (
 id TEXT PRIMARY KEY, source TEXT NOT NULL, strategy TEXT NOT NULL, input_digest TEXT NOT NULL,
 cutoff TEXT NOT NULL, recorded TEXT NOT NULL, receipt TEXT NOT NULL,
 UNIQUE(source,strategy,input_digest));
CREATE TABLE IF NOT EXISTS idea_choices (
 run TEXT NOT NULL REFERENCES idea_runs(id), identity TEXT NOT NULL, issuer TEXT NOT NULL,
 product TEXT NOT NULL, horizon TEXT NOT NULL CHECK(horizon IN ('rotation','growth')),
 role TEXT NOT NULL CHECK(role IN ('candidate','lead','comparisonOnly','rejected')),
 rationale TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(run,identity));
CREATE TABLE IF NOT EXISTS idea_refs (
 run TEXT NOT NULL, identity TEXT NOT NULL, fact_key TEXT NOT NULL, body TEXT NOT NULL,
 PRIMARY KEY(run,identity,fact_key), FOREIGN KEY(run,identity) REFERENCES idea_choices(run,identity));
CREATE TABLE IF NOT EXISTS idea_delivery (
 run TEXT NOT NULL REFERENCES idea_runs(id), channel TEXT NOT NULL, recorded TEXT NOT NULL,
 digest TEXT NOT NULL, PRIMARY KEY(run,channel));
CREATE TABLE IF NOT EXISTS idea_outcomes (
 run TEXT NOT NULL, identity TEXT NOT NULL, basis TEXT NOT NULL, sessions INTEGER NOT NULL,
 start TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
 PRIMARY KEY(run,identity,basis,sessions), FOREIGN KEY(run,identity) REFERENCES idea_choices(run,identity));
PRAGMA user_version=7;
COMMIT;
