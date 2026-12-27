BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS input_sets(
 id TEXT PRIMARY KEY, scope TEXT NOT NULL, cutoff TEXT NOT NULL, observed TEXT NOT NULL, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS fact_versions(
 id TEXT PRIMARY KEY, scope TEXT NOT NULL, origin TEXT NOT NULL, prior TEXT REFERENCES fact_versions,
 observed TEXT NOT NULL, body TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS fact_source ON fact_versions(scope,origin,observed);
CREATE TABLE IF NOT EXISTS cycles(
 id TEXT PRIMARY KEY, scope TEXT NOT NULL, origin TEXT NOT NULL, parent TEXT REFERENCES cycles, opened TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS case_links(
 id TEXT PRIMARY KEY, scope TEXT NOT NULL, cycle TEXT REFERENCES cycles, issuer TEXT NOT NULL, symbol TEXT NOT NULL,
 product TEXT NOT NULL, opened TEXT NOT NULL, legacy TEXT);
CREATE TABLE IF NOT EXISTS case_versions(
 seq INTEGER PRIMARY KEY, link TEXT NOT NULL REFERENCES case_links, horizon TEXT CHECK(horizon IN('rotation','growth')),
 prior INTEGER REFERENCES case_versions, recorded TEXT NOT NULL, digest TEXT NOT NULL, body TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS latest_case ON case_versions(link,horizon,recorded,seq);
CREATE TABLE IF NOT EXISTS decisions(
 id TEXT PRIMARY KEY, inputs TEXT NOT NULL REFERENCES input_sets, decided TEXT NOT NULL, strategy TEXT NOT NULL,
 digest TEXT NOT NULL, body TEXT NOT NULL, UNIQUE(inputs,strategy));
CREATE TABLE IF NOT EXISTS releases(
 id TEXT PRIMARY KEY, decision TEXT NOT NULL UNIQUE REFERENCES decisions, committed TEXT NOT NULL, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS deliveries(
 id TEXT PRIMARY KEY, release TEXT NOT NULL REFERENCES releases, channel TEXT NOT NULL, rendered TEXT NOT NULL,
 status TEXT NOT NULL, digest TEXT, UNIQUE(release,channel,rendered));
CREATE TABLE IF NOT EXISTS observations(
 decision TEXT NOT NULL REFERENCES decisions, company TEXT NOT NULL, basis TEXT NOT NULL, sessions INTEGER NOT NULL,
 start TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', PRIMARY KEY(decision,company,basis,sessions));
CREATE TABLE IF NOT EXISTS case_imports(source TEXT PRIMARY KEY);
PRAGMA user_version=5;
COMMIT;
