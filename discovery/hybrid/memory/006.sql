BEGIN IMMEDIATE;
CREATE TABLE ecosystem_nodes (
  id TEXT PRIMARY KEY, scope TEXT NOT NULL, kind TEXT NOT NULL,
  subject TEXT NOT NULL, first_seen TEXT NOT NULL, body TEXT NOT NULL,
  UNIQUE(scope, kind, subject)
);
CREATE TABLE relation_versions (
  seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, scope TEXT NOT NULL,
  root TEXT NOT NULL REFERENCES ecosystem_nodes(id), edge_key TEXT NOT NULL,
  src TEXT NOT NULL REFERENCES ecosystem_nodes(id),
  dst TEXT NOT NULL REFERENCES ecosystem_nodes(id),
  horizon TEXT NOT NULL, prior TEXT REFERENCES relation_versions(id),
  observed TEXT NOT NULL, state TEXT NOT NULL, digest TEXT NOT NULL,
  run TEXT NOT NULL, body TEXT NOT NULL, CHECK(src <> dst),
  UNIQUE(scope, root, edge_key, horizon, run)
);
CREATE INDEX relation_asof ON relation_versions(scope,root,edge_key,horizon,observed,seq);
CREATE TABLE field_observations (
  id TEXT PRIMARY KEY, scope TEXT NOT NULL, field TEXT NOT NULL REFERENCES ecosystem_nodes(id),
  session TEXT NOT NULL, observed TEXT NOT NULL, basket TEXT NOT NULL,
  method TEXT NOT NULL, panel TEXT NOT NULL, body TEXT NOT NULL,
  UNIQUE(scope,field,session,basket,method,panel)
);
CREATE INDEX field_asof ON field_observations(scope,field,observed);
CREATE TABLE leads (
  id TEXT PRIMARY KEY, scope TEXT NOT NULL, origin TEXT NOT NULL,
  subject TEXT NOT NULL, premise TEXT NOT NULL, first_seen TEXT NOT NULL,
  UNIQUE(scope, origin, subject, premise)
);
CREATE TABLE lead_events (
  seq INTEGER PRIMARY KEY, lead TEXT NOT NULL REFERENCES leads(id),
  run TEXT NOT NULL, stage TEXT NOT NULL, observed TEXT NOT NULL,
  link TEXT REFERENCES case_links(id), digest TEXT NOT NULL, body TEXT NOT NULL,
  UNIQUE(lead, run, stage, digest)
);
CREATE INDEX lead_asof ON lead_events(lead, observed, seq);
CREATE TABLE gap_results(job TEXT PRIMARY KEY REFERENCES jobs(id),observed TEXT NOT NULL,body TEXT NOT NULL);
PRAGMA user_version=6;
COMMIT;
