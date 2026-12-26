import { createHash } from "node:crypto";

const clean = (s) =>
  String(s ?? "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
const canonical = (x) =>
  Array.isArray(x)
    ? x.map(canonical)
    : x && typeof x === "object"
      ? Object.fromEntries(
          Object.keys(x)
            .sort()
            .map((k) => [k, canonical(x[k])]),
        )
      : x;
export const id = (x) =>
  createHash("sha256")
    .update(JSON.stringify(canonical(x)))
    .digest("hex");
const utc = (t) => new Date(t).toISOString();
export function rememberFact(db, scope, origin, body, at) {
  const prev = db.get(
    "SELECT id,body FROM fact_versions WHERE scope=? AND origin=? ORDER BY rowid DESC LIMIT 1",
    scope,
    origin,
  );
  const raw = JSON.stringify(canonical(body));
  if (prev?.body === raw) return prev.id;
  const key = id([scope, origin, prev?.id, body]);
  db.run(
    "INSERT OR IGNORE INTO fact_versions VALUES(?,?,?,?,?,?)",
    key,
    scope,
    origin,
    prev?.id ?? null,
    utc(at),
    raw,
  );
  return key;
}
export function asOf(db, scope, cut) {
  return db
    .all(
      `SELECT c.*,v.seq,v.horizon,v.prior,v.recorded,v.body FROM case_links c JOIN case_versions v ON v.link=c.id
 WHERE c.scope=? AND v.recorded<=? AND v.seq=(SELECT seq FROM case_versions b WHERE b.link=c.id AND b.horizon=v.horizon AND b.recorded<=? ORDER BY recorded DESC,seq DESC LIMIT 1) ORDER BY v.seq`,
      scope,
      utc(cut),
      utc(cut),
    )
    .map((r) => ({ ...r, body: JSON.parse(r.body) }));
}
// Callers own the transaction containing all affected companies and both clocks.
export function registerCase(db, scope, x, at) {
  at = utc(at);
  const issuer = String(x.issuer || x.symbol);
  const prior =
    x.prior && db.get("SELECT * FROM case_links WHERE scope=? AND id=? AND issuer=?", scope, x.prior, issuer);
  const origin = x.origin || x.sourceUrl;
  const parent = prior && x.renewed ? prior.cycle : null;
  const cycle = prior && !x.renewed ? prior.cycle : id([scope, origin, parent]);
  db.run("INSERT OR IGNORE INTO cycles VALUES(?,?,?,?,?)", cycle, scope, origin, parent, at);
  const link = prior && !x.renewed ? prior.id : id([scope, cycle, issuer, clean(x.product)]);
  db.run(
    "INSERT OR IGNORE INTO case_links VALUES(?,?,?,?,?,?,?,?)",
    link,
    scope,
    cycle,
    issuer,
    x.symbol,
    x.product,
    at,
    x.legacy ?? null,
  );
  const opened = db.get("SELECT opened FROM case_links WHERE id=?", link).opened;
  const versions = {};
  for (const horizon of ["rotation", "growth"]) {
    const v = x[horizon];
    if (!v) continue;
    const prev = db.get(
      "SELECT * FROM case_versions WHERE link=? AND horizon=? ORDER BY recorded DESC,seq DESC LIMIT 1",
      link,
      horizon,
    );
    const body = { ...v, refs: [...new Set(v.refs ?? [])].sort() };
    const digest = id(body);
    if (prev?.digest === digest) {
      versions[horizon] = prev.seq;
      continue;
    }
    if (prev && at < prev.recorded) throw Error("late case revision");
    const r = db.run(
      "INSERT INTO case_versions(link,horizon,prior,recorded,digest,body) VALUES(?,?,?,?,?,?)",
      link,
      horizon,
      prev?.seq ?? null,
      at,
      digest,
      JSON.stringify(body),
    );
    versions[horizon] = r.lastInsertRowid;
  }
  return { link, opened, versions, cycle };
}
export function watchVersion(db, p, snap, at) {
  const one = (h) => {
    const edge = snap.edges?.[h];
    return {
      thesis: p[h],
      review: p.company?.review,
      state: edge?.state,
      next: snap.next,
      invalid: p.invalid,
      refs: edge?.refs,
      counters: edge?.counters,
      expires: edge?.reviewMs,
    };
  };
  return registerCase(
    db,
    "watch",
    {
      symbol: p.symbol,
      issuer: p.issuer,
      origin: p.event.url,
      product: p.product,
      legacy: p.id,
      rotation: one("rotation"),
      growth: one("growth"),
    },
    at,
  );
}
export function expertVersion(db, kind, x, symbols, at, key) {
  const scope = "private/" + kind;
  const origin = String(x.path || id([x.sector, x.event]));
  const out = [];
  for (const symbol of [...new Set(symbols)].sort()) {
    const h = (k) => ({
      thesis: x[k],
      chain: x.chain,
      next: x.catalyst,
      invalid: x.invalid,
      state: x.change,
      refs: x.sources,
    });
    out.push(
      registerCase(
        db,
        scope,
        {
          origin,
          symbol,
          product: x.sector || x.lead || origin,
          legacy: key,
          rotation: h("rotation"),
          growth: h("growth"),
        },
        at,
      ),
    );
  }
  return out;
}
export function importLegacy(db) {
  // No inferred publication or retroactive performance start for legacy records.
  return db.tx(() => {
    const mark = (key) => db.run("INSERT OR IGNORE INTO case_imports VALUES(?)", key).changes;
    let added = 0;
    for (const row of db.all(
      "SELECT r.seq,r.recorded,r.snapshot,p.seed FROM revisions r JOIN paths p ON r.path=p.id ORDER BY r.seq",
    )) {
      if (!mark("watch/" + row.seq)) continue;
      watchVersion(db, JSON.parse(row.seed), JSON.parse(row.snapshot), row.recorded);
      added++;
    }
    if (db.get("SELECT 1 FROM sqlite_master WHERE name='expert_cases'")) {
      for (const r of db.all("SELECT * FROM expert_cases ORDER BY created,rowid")) {
        if (!mark("expert/" + r.id)) continue;
        const x = JSON.parse(r.body);
        expertVersion(db, x.kind, x, x.symbols ?? [], r.created, r.id);
        added++;
      }
    }
    return added;
  });
}
