import { localReview } from "../market/expand.mjs";
import { hash } from "../store.mjs";
export function savePlan(db, event, plan, snapshot) {
  if (snapshot) {
    const { digest, ...body } = snapshot;
    if (
      hash(body) !== digest ||
      plan.snapshot !== digest ||
      !(Date.parse(snapshot.at) <= Date.parse(plan.recorded))
    )
      throw Error("invalid discovery snapshot");
  }
  return db.tx(() => {
    if (snapshot)
      db.run(
        "INSERT OR IGNORE INTO discovery_snapshots VALUES(?,?,?,?)",
        snapshot.digest,
        snapshot.at,
        snapshot.source,
        JSON.stringify(snapshot),
      );
    const { rows, ...payload } = plan;
    const id = hash([hash(event), payload]);
    db.run(
      "INSERT OR IGNORE INTO discovery_plans VALUES(?,?,?,?,?,?)",
      id,
      event.url,
      hash(event),
      plan.recorded,
      plan.snapshot,
      JSON.stringify(payload),
    );
    for (const x of rows)
      db.run(
        "INSERT OR IGNORE INTO discovery_checks VALUES(?,?,?,?,?)",
        id,
        x.branch,
        x.listing,
        x.symbol,
        x.disposition,
      );
    return id;
  });
}
export function loadPlan(db, event, cut) {
  const row = db.get(
    "SELECT id,payload FROM discovery_plans WHERE url=? AND event_digest=? AND recorded<=? ORDER BY recorded DESC,rowid DESC LIMIT 1",
    event.url,
    hash(event),
    new Date(cut).toISOString(),
  );
  if (!row) return null;
  const plan = JSON.parse(row.payload);
  if (hash([hash(event), plan]) !== row.id) throw Error("discovery plan mismatch");
  return { id: row.id, ...plan };
}

export function reviewLocal(db, planId, packet, cut) {
  const row = db.get("SELECT payload FROM discovery_plans WHERE id=?", planId);
  if (!row) return null;
  const plan = JSON.parse(row.payload);
  plan.rows = db.all("SELECT symbol,disposition FROM discovery_checks WHERE plan=? ORDER BY symbol", planId);
  const since = new Date(Date.parse(cut) - 7 * 86400000).toISOString();
  const feed = db.all(
    `SELECT s.observed,s.body FROM signals s WHERE s.observed BETWEEN ? AND ?
 AND json_extract(s.body,'$.source')='feed'
 AND NOT EXISTS (SELECT 1 FROM signals n WHERE n.prior=s.id AND n.observed<=?)`,
    since,
    cut,
    cut,
  );
  return localReview(
    plan,
    packet,
    feed.map((x) => ({ ...JSON.parse(x.body), at: x.observed })),
    cut,
  );
}
