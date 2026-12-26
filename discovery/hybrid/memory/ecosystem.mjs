import { id } from "./cases.mjs";
export function graphAt(db, scope, cut) {
  const rows = (q, ...args) => db.all(q, ...args).map((x) => JSON.parse(x.body));
  const edges = rows(
    "SELECT body FROM (SELECT body,ROW_NUMBER() OVER(PARTITION BY root,edge_key,horizon ORDER BY observed DESC,seq DESC) AS r FROM relation_versions WHERE scope=? AND observed<=?) WHERE r=1",
    scope,
    cut,
  );
  const history = rows(
    "SELECT body FROM field_observations WHERE scope=? AND observed<=? AND session>=date(?,'-120 days') ORDER BY observed",
    scope,
    cut,
    cut,
  );
  const questions =
    scope === "I"
      ? rows("SELECT body FROM gap_results WHERE observed<=? ORDER BY observed DESC LIMIT 6", cut)
      : [];
  const previous =
    scope === "I"
      ? db.get("SELECT body FROM releases WHERE committed<=? ORDER BY committed DESC LIMIT 1", cut)
      : null;
  const waiting = previous ? (JSON.parse(previous.body).held ?? []).filter((x) => x.next && x.root) : [];
  const lastSeen = new Map(
    db
      .all(
        "SELECT l.subject,MAX(e.observed) AS stamp FROM lead_events e JOIN leads l ON e.lead=l.id WHERE l.scope=? AND e.stage='expanded' AND e.observed<=? GROUP BY l.subject",
        scope,
        cut,
      )
      .map((x) => [x.subject, x.stamp]),
  );
  return { edges, history, questions, waiting, lastSeen };
}
function node(db, kind, name, at) {
  const key = id(["I", kind, name]);
  db.run(
    "INSERT OR IGNORE INTO ecosystem_nodes VALUES(?,'I',?,?,?,?)",
    key,
    kind,
    name,
    at,
    JSON.stringify({ name }),
  );
  return key;
}
export function appendRevision(db, e, run, at) {
  const root = node(db, "event", e.root, at);
  const src = e.root === e.from ? root : node(db, "field", e.from, at);
  const dst = node(db, "field", e.to, at);
  db.run(
    "INSERT INTO relation_versions(id,scope,root,edge_key,src,dst,horizon,prior,observed,state,digest,run,body) VALUES(?,'I',?,?,?,?,?,?,?,?,?,?,?)",
    e.id,
    root,
    e.key,
    src,
    dst,
    e.horizon,
    e.prior,
    at,
    e.state,
    e.digest,
    run,
    JSON.stringify(e),
  );
}
export function saveObservation(db, o, at) {
  const field = node(db, "field", o.name, at);
  db.run(
    "INSERT OR IGNORE INTO field_observations VALUES(?,'I',?,?,?,?,?,?,?)",
    o.id,
    field,
    o.session,
    at,
    o.basket,
    "att1",
    o.panel,
    JSON.stringify(o),
  );
}
