import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import * as c14 from "../../../development/discovery/hybrid/contracts.ts";
import { candidates as select14 } from "../../../development/discovery/hybrid/finance.mjs";
import { selectCompanies } from "../../../development/discovery/hybrid/market/discovery.mjs";
import { assessEvidence } from "../../../development/discovery/hybrid/market/verification.mjs";
import { research as g14 } from "../../../development/discovery/hybrid/research.mjs";
import { profile } from "../../../development/discovery/hybrid/strategies/index.mjs";
import * as c13 from "../../../discovery/hybrid/contracts.ts";
import { candidates as select13 } from "../../../discovery/hybrid/finance.mjs";
import { research as g13 } from "../../../discovery/hybrid/research.mjs";
import { attributed } from "../../discovery/hybrid/contracts.ts";
import { saveResearch } from "../../discovery/hybrid/memory/ideas.mjs";
import { journal } from "../../discovery/hybrid/memory/journal.mjs";
import { research as g15 } from "../../discovery/hybrid/research.mjs";
import { researchRequest } from "../../discovery/hybrid/search.mjs";

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
execFileSync("shasum", ["-a", "256", "-c", "frozen.sha256"]);
const dir = "../../evaluation/g15/";
const read = (p) => JSON.parse(readFileSync(p));
const manifest = read("requests.json");
const { expected, loss } = read("key.json");
const questions = read("cases.json").flatMap(([event, companies, context, notes]) =>
  notes.map((note) => ({ companies, note })),
);
assert.equal(questions.length, 16);
assert.equal(manifest.length, 96);
assert.deepEqual(z.toJSONSchema(c13.findings), z.toJSONSchema(c14.findings));
const db = journal(":memory:", 7),
  runs = [],
  diag = [],
  checks = [];
const eq = (a, b) => [...new Set(a)].sort().join(" ") === [...new Set(b)].sort().join(" ");
const packet = new Map();
let missing = 0;
const symbols = (rows) => [...new Set(rows.map((f) => f.symbol))];
// One research round only. No second question, external finance or critic.
async function once(research, x) {
  let calls = 0;
  const firms = [];
  const result = await research(x.meta.event, x.meta.event.day, false, {
    search: async () => {
      calls++;
      return { ...x, answer: { ...structuredClone(x.answer), question: "" } };
    },
    checkCompany: async (f) => {
      firms.push(f.symbol);
      return { ...f, values: null, status: "not-measured" };
    },
    verify: async () => ({ status: "missing" }),
    critique: async () => null,
  });
  assert.equal(calls, 1);
  if (result.selection) saveResearch(db, result, x.receipt.at);
  return { names: symbols(result.firms), queried: firms };
}
function evaluate(n, order, version, got, x) {
  const target = expected[n - 1].split(" ").filter(Boolean);
  const extras = got.names.filter((s) => !target.includes(s)),
    miss = target.filter((s) => !got.names.includes(s));
  const { input_tokens: i, output_tokens: o, cached_input_tokens: c } = x.receipt.usage;
  runs.push({
    n,
    order,
    version,
    target,
    got: got.names,
    first: target.length ? target.includes(got.names[0]) : null,
    exact: eq(got.names, target),
    extras,
    miss,
    lossMiss: miss.filter((s) => loss.includes(s)),
    queried: got.queried,
    tokens: i + o,
    cached: c,
    ms: x.receipt.elapsedMs,
  });
}
// Adapter diagnostic ONLY. Raw G1.5 proposed firms enter all three systems, with no invented prices, rivals or orders.
function adapt(x, g15) {
  const { n, event, order } = x.meta,
    src = questions[n - 1],
    cut = event.day + "T20:00:00Z";
  const graph = { edges: [], paths: [] },
    news = [{ url: event.url, eventKey: event.id, revision: "new" }];
  const rows = [];
  for (const f of x.answer.firms) {
    const idea = x.answer.ideas.find((y) => y.symbol === f.symbol && y.horizon === "rotation");
    const fact = src.companies.find((s) => s.startsWith(f.symbol + " "));
    if (!fact || !idea) continue;
    rows.push({
      symbol: f.symbol,
      product: idea.product,
      change: idea.surprise,
      chain: idea.capture,
      remaining: idea.remaining,
      next: idea.trigger,
      due: idea.due,
      invalid: idea.invalid,
      route: "event",
      sourceUrl: event.url,
      leader: "",
      theme: event.event,
      customer: "",
      business: "",
      attention: "",
      counter: x.answer.competing,
      rotation: x.answer.rotation,
      growth: x.answer.growth,
      advantage: idea.reason,
      fragility: "",
      prior: "",
      renewed: false,
      shortState: "conditional",
      longState: "conditional",
      progress: "unknown",
      evidence: [{ url: event.url, quote: fact, day: event.day, fact }],
    });
  }
  const { accepted } = selectCompanies(rows, { news, cut });
  const cases = accepted.map((c) => ({
    ...c,
    origin: event.id,
    link: c.symbol,
    opened: cut,
    evidence: c.evidence.map((e) => ({ ...e, proof: { status: "match" } })),
  }));
  const strategy = profile({ strategies: ["swingNext"] });
  const d = strategy.decide({
    cut,
    graph,
    cases: assessEvidence({ cases }, graph, { questions: [] }),
    comparisons: [],
    fieldIdeas: [],
    observations: [],
    options: strategy.plan.discoveryPlan,
  });
  diag.push({
    n,
    order,
    raw: symbols(x.answer.firms),
    g13: symbols(select13(x.answer.firms)),
    g14: symbols(d.top),
    g15: g15.names,
    reasons: d.ranked.map((r) => [r.symbol, r.reason]),
  });
}
for (const meta of manifest) {
  const path = dir + "answers/" + meta.key + ".json";
  if (!existsSync(path)) {
    missing++;
    continue;
  }
  const x = read(path);
  assert.deepEqual(x.meta, meta);
  assert.equal(x.receipt.searches, 0);
  assert.equal(x.receipt.tools.length, 0);
  assert.equal(meta.model, "gpt-6.2-sol");
  assert.equal(meta.effort, "low");
  const { n, order, arm, event } = meta,
    k = n + order;
  if (packet.has(k)) assert.equal(packet.get(k), meta.packet);
  packet.set(k, meta.packet);
  assert.equal(c13.prompt(event, event.day), c14.prompt(event, event.day));
  assert.equal(c13.prompt(event, event.day), researchRequest(event, event.day, null, false).request);
  const text = JSON.stringify(x.answer);
  if (/수주|계약|발주|주문|납품|구매 확정|매출 확정/.test(text))
    checks.push([
      meta.key,
      [...new Set(text.match(/[^"{}]{0,32}(?:수주|계약|발주|주문|납품|구매 확정|매출 확정)[^"{}]{0,35}/g))],
    ]);
  if (arm === "g15") {
    attributed.parse(x.answer);
    const r = await once(g15, x);
    evaluate(n, order, "G1.5", r, x);
    adapt(x, r);
  } else {
    c13.findings.parse(x.answer);
    c14.findings.parse(x.answer);
    const a = await once(g13, x);
    assert.deepEqual(a.names, symbols(select13(x.answer.firms)));
    if (arm === "shared") {
      const b = await once(g14, x);
      assert.deepEqual(b.names, symbols(select14(x.answer.firms)));
      evaluate(n, order, "G1.3", a, x);
      evaluate(n, order, "G1.4", b, x);
    } else evaluate(n, order, "비교만", a, x);
  }
}
assert.equal(missing, 0, "incomplete responses");
assert.equal(packet.size, 32);
assert.equal(runs.length, 128);
assert.deepEqual(db.all("pragma foreign_key_check"), []);
db.close();
const summary = [];
for (const version of ["G1.3", "G1.4", "비교만", "G1.5"]) {
  for (const order of ["forward", "reverse"]) {
    const v = runs.filter((r) => r.order === order && r.version === version);
    const total = (key) => v.reduce((a, r) => a + r[key], 0);
    const hit = (lo, hi) => v.filter((x) => x.n >= lo && x.n <= hi && x.exact).length;
    summary.push({
      version,
      order,
      exact: hit(1, 16),
      single: hit(1, 8),
      dual: hit(9, 10),
      abstain: hit(11, 12),
      other: hit(13, 16),
      first: v.filter((x) => x.first).length,
      extra: v.flatMap((r) => r.extras).length,
      miss: v.flatMap((r) => r.miss).length,
      lossMiss: v.flatMap((r) => r.lossMiss).length,
      stable: v.filter((x) =>
        eq(x.got, runs.find((r) => r.n === x.n && r.version === version && r.order !== order).got),
      ).length,
      tokens: total("tokens"),
      cached: total("cached"),
      ms: total("ms"),
    });
  }
}
console.table(summary);
writeFileSync(dir + "post-fix.json", JSON.stringify({ summary, runs, diag, checks }, null, 2));
