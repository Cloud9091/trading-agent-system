import { hash, memo } from "../store.mjs";
import { execution } from "../runtime/execution.mjs";
import { cachedMarketReader } from "../../../scripts/toss/vault.mjs";
import { setTimeout as pause } from "node:timers/promises";
import { resolveBranches, collectSnapshot } from "./catalog.mjs";
import { expansion } from "./expand.mjs";
import { savePlan, loadPlan } from "../memory/discovery.mjs";

// Development only. No tokens are acquired by this code; callers can inject a frozen reader.
export function marketReader(online, read = cachedMarketReader()) {
  const day = new Date().toISOString().slice(0, 10);
  return (...args) =>
    memo(["catalog-v1", day, ...args], online, async () => {
      if (!execution.catalog || !execution.allowNetwork) throw Error("offline");
      await pause(900);
      const data = await read(...args);
      return { data, at: new Date().toISOString() };
    });
}
// A later correction or withdrawal of the same event ends the reuse of its first quotation.
function superseded(db, view, { eventKey, url }) {
  const later = db.all(
    "SELECT body FROM market_views WHERE recorded>(SELECT recorded FROM market_views WHERE id=?)",
    view,
  );
  return later.some((v) =>
    JSON.parse(v.body).news.some(
      (n) =>
        ["correction", "withdrawal"].includes(n.revision) &&
        ((eventKey && n.eventKey === eventKey) || n.url === url || n.replacesUrl === url),
    ),
  );
}
export function requestContext(db, event) {
  const items = db.all(
    "SELECT view_id,payload FROM market_actions WHERE kind='research' AND json_extract(payload,'$.incident.url')=? ORDER BY rowid DESC",
    event.url,
  );
  for (const item of items) {
    const x = JSON.parse(item.payload);
    if (!x.incident || hash(x.incident) !== hash(event)) continue;
    if (x.evidence && superseded(db, item.view_id, x.evidence)) delete x.evidence;
    return x;
  }
  return { eventKey: event.url, symbols: [], followups: [] };
}
export async function prepareExpansion(db, event, first, opts = {}) {
  const get = opts.get ?? marketReader(true);
  const payload = opts.payload ?? requestContext(db, event);
  const branches = (opts.branches ?? first.ecosystem?.branches ?? payload.branches ?? []).slice(0, 2);
  if (!branches.length && !payload.followups?.length) return null;
  const route = { branches, eventKey: payload.eventKey || event.url, revision: payload.revision || "new" };
  let catalog = [],
    snapshot = null;
  if (branches.length) {
    try {
      const list = await get("sectors");
      if (!(Date.parse(list.at) <= Date.parse(opts.recorded ?? new Date().toISOString())))
        throw Error("future catalog");
      catalog = list.data;
      snapshot = await collectSnapshot(list, resolveBranches(route, catalog), get);
    } catch {
      catalog = [];
    }
  }
  const recorded = opts.recorded ?? new Date().toISOString();
  if (snapshot && !(Date.parse(snapshot.at) <= Date.parse(recorded))) snapshot = null;
  const baseline = [...new Set([...(payload.symbols ?? []), ...first.ideas.map((x) => x.symbol)])];
  const packet = expansion({
    event: route,
    branches,
    baseline,
    followups: payload.followups,
    catalog,
    snapshot,
    recorded,
    publicEvidence: opts.publicEvidence,
  });
  savePlan(db, event, packet, snapshot);
  return loadPlan(db, event, recorded);
}
