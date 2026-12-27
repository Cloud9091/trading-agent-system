BEGIN IMMEDIATE;
CREATE TABLE discovery_snapshots (
 digest TEXT PRIMARY KEY, observed TEXT NOT NULL, source TEXT NOT NULL, payload TEXT NOT NULL);
CREATE TABLE discovery_plans (
 id TEXT PRIMARY KEY, url TEXT NOT NULL, event_digest TEXT NOT NULL, recorded TEXT NOT NULL,
 snapshot TEXT REFERENCES discovery_snapshots(digest), payload TEXT NOT NULL);
CREATE INDEX discovery_asof ON discovery_plans(url,event_digest,recorded);
CREATE TABLE discovery_checks (
 plan TEXT NOT NULL REFERENCES discovery_plans(id), branch TEXT NOT NULL, listing TEXT NOT NULL,
 symbol TEXT NOT NULL, disposition TEXT NOT NULL, PRIMARY KEY(plan,branch,listing,symbol));
CREATE TABLE discovery_links (
 run TEXT NOT NULL REFERENCES idea_runs(id), plan TEXT NOT NULL REFERENCES discovery_plans(id),
 PRIMARY KEY(run,plan));
CREATE TABLE discovery_reviews(
 run TEXT NOT NULL REFERENCES idea_runs(id), plan TEXT NOT NULL REFERENCES discovery_plans(id),
 digest TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(run,plan,digest));
PRAGMA user_version=8;
COMMIT;
