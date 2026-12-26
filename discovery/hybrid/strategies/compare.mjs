import { id } from "../memory/cases.mjs";

const clean = (x) =>
  String(x ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\d]/gu, "")
    .replace(/^(미상|미확인|unknown|na)$/, "");
export function demandKey(x, comparison, edges) {
  const edge = edges.find((e) => e.root === x.origin && e.to === x.theme && e.horizon === "rotation");
  const buyer = clean(edge?.buyer) || clean(x.customer);
  const spend = clean(edge?.spend) || clean(x.theme) || clean(x.product);
  const project = clean(comparison?.project);
  // A purchase is shared even if two headlines have different event keys.
  return id([buyer || x.origin, buyer ? project : "", spend, clean(comparison?.role) || spend]);
}
export function compareEvent(cases, comparisons, horizon) {
  const rows = new Map();
  for (const x of cases) {
    const refs = new Set([x.sourceUrl, ...x.evidence.map((e) => e.url)]);
    const candidates = comparisons.filter(
      (c) =>
        c.candidate === x.symbol &&
        c.eventKey === x.origin &&
        c.horizon === horizon &&
        c.refs.some((r) => refs.has(r)),
    );
    const c = candidates.find((c) => c.field === x.theme) ?? candidates[0];
    if (!c) continue;
    const votes = new Set(candidates.map((y) => y.preference));
    const target = cases.find((y) => y.symbol === c.alternative && y.origin === x.origin);
    const decisive = c.edge && c.blocker && target && target !== x && votes.size === 1;
    rows.set(x.link, { ...c, preference: decisive ? c.preference : "unresolved" });
  }
  for (const [key, c] of rows) {
    const seen = new Set(),
      chain = [];
    let r = c;
    while (r && r.preference === "candidate") {
      if (seen.has(r.candidate)) {
        for (const a of chain) a.preference = "unresolved";
        break;
      }
      seen.add(r.candidate);
      chain.push(r);
      r = [...rows.values()].find((y) => y.candidate === r.alternative && y.eventKey === c.eventKey);
    }
    rows.set(key, c);
  }
  return rows;
}
