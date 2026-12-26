import assert from "node:assert/strict";
import test from "node:test";
import { firstLead } from "../../specs/investing/policy.ts";
import { opportunities } from "./dashboard/opportunities.mjs";
import { observeAll, panelFor, tracePropagation, transition } from "./market/attention.mjs";
import { prepareDecision } from "./market/decision.mjs";
import { affectedPaths, livePaths, normalizeRelations } from "./market/ecosystem.mjs";
import { planExpansion } from "./market/expand.mjs";
import { alternate, selectHints } from "./market/leads.mjs";
import { commit } from "./memory/delivery.mjs";
import { appendRevision, graphAt } from "./memory/ecosystem.mjs";
import { journal } from "./memory/journal.mjs";
import { recordLead } from "./memory/leads.mjs";
import { refreshUniverse } from "./runtime/universe.mjs";
import { discoveryPlan, profile } from "./strategies/index.mjs";

const cut = "2026-01-04T12:00:00.000Z",
  later = "2026-01-05T13:00:00.000Z";
function dbFor(t) {
  const db = journal(":memory:");
  t.after(() => db.close());
  return db;
}
const event = {
  headline: "chip",
  fact: "first adoption",
  url: "https://example.org/news",
  symbols: [],
  date: "2026-01-03",
  eventKey: "new",
};
const view = { news: [event], calendar: [], id: "v", cut, recorded: cut, receipt: { experiment: "test" } };
const fixed = {
  view: "v",
  cut,
  received: cut,
  questions: [],
  gaps: [],
  findings: [],
  excluded: [],
  cases: [],
};
const make = (symbol, extras = {}) => ({
  symbol,
  leader: "XYZ",
  route: "follower",
  sourceUrl: event.url,
  origin: "new",
  theme: "services",
  customer: "end user",
  product: "meter",
  change: "paid launch",
  chain: "buyer and adoption",
  remaining: "second order",
  next: "certification",
  due: "2026-02-02",
  invalid: "delay",
  advantage: "test",
  attention: "early",
  business: "trial",
  counter: "substitute",
  fragility: "loss",
  prior: "",
  renewed: false,
  rotation: "first order",
  growth: "margin",
  progress: "trial",
  shortState: "conditional",
  longState: "conditional",
  price: { 5: { spy: 0 }, 21: { spy: -2, group: -4 }, 63: {}, around: {} },
  evidence: [
    {
      day: "2026-01-02",
      url: "https://example.org/facts",
      quote: "verified quote in this article",
      fact: "buyer confirmed",
      proof: { status: "match" },
    },
  ],
  ...extras,
});
const opts = discoveryPlan(),
  limits = opts.ecosystem;
const edge = (from, to, more = {}) => ({
  from,
  to,
  root: "new",
  sign: "positive",
  buyer: "utility",
  spend: to,
  kind: "demand",
  condition: "orders",
  counter: "replacement",
  next: "bid",
  due: "",
  horizon: "rotation",
  refs: [event.url],
  ...more,
});
const answer = (relations) => ({
  relations,
  roots: [{ eventKey: "new", expectation: "base", surprise: "paid launch" }],
  nodes: [...new Set(relations.map((x) => x.to))].map((name) => ({ name, aliases: [], symbols: [] })),
  fieldIdeas: relations.map((e) => ({
    root: e.root,
    field: e.to,
    horizon: "rotation",
    expected: "lead",
    whyNext: e.condition,
    alternative: "competition",
    invalid: "delay",
    checkBy: "2026-02-01",
  })),
  comparisons: [],
});
const graph = (rows, prior = [], changes = [], time = cut) =>
  normalizeRelations(
    { edges: prior },
    answer(rows),
    [event],
    new Map([[event.url, "f"]]),
    changes,
    limits,
    time,
  );
const tape = { prices: {}, groups: [], articles: [] };
const engine = profile({ strategies: ["swingNext", "swing"] });
function run(db, a, rows) {
  const ready = prepareDecision(db, view, a, tape, { ...fixed, cases: rows }, opts);
  return commit(db, view, ready, engine, cut);
}
test("A17 unseeded event branches before a ticker is known and delivers once", (t) => {
  const db = dbFor(t);
  const a = answer([edge("new", "fabric"), edge("fabric", "testing"), edge("fabric", "labor")]);
  const r = run(db, a, []);
  assert.equal(r.selected, "swingNext");
  assert.equal(r.top.length, 0);
  assert.equal(r.fieldCalls.length, 2);
  assert.match(opportunities(r), /다음 관심 분야/);
  assert.equal(graphAt(db, "I", cut).edges.length, 3);
  assert.equal(run(db, a, []).id, r.id);
  assert.equal(db.get("SELECT count(*) n FROM decisions").n, 1);
});
test("A18 expand beyond two steps across runs, cycles stop, independent paths survive", () => {
  const a = graph([edge("new", "a"), edge("a", "b"), edge("b", "c")]);
  assert.equal(a.held.length, 1);
  const b = graph([edge("b", "c"), edge("c", "a"), edge("new", "d"), edge("d", "c")], a.edges);
  assert.equal(livePaths(b, "new", "c", "rotation").length, 2);
  assert.ok(b.paths.every((p) => new Set(p.map((e) => e.to)).size === p.length));
  assert.deepEqual(
    affectedPaths(b.paths, [b.edges.find((e) => e.to === "d").key]),
    b.paths.filter((p) => p[0].to === "d"),
  );
  const changed = b.edges.map((e) => (e.to === "d" ? { ...e, state: "withdrawn" } : e));
  assert.equal(livePaths(graph([], changed), "new", "c", "rotation").length, 1);
});
test("A18 as-of announcement, withdrawal, reopening and scope isolation", (t) => {
  const db = dbFor(t),
    a = graph([edge("new", "a")]);
  const b = graph(
    [],
    a.edges,
    [
      {
        proof: { status: "match" },
        revision: "withdrawal",
        url: "https://example.org/b",
        replacesUrl: event.url,
      },
    ],
    later,
  );
  const end = "2026-01-07T00:00:00.000Z";
  const c = graph([edge("new", "a")], b.edges, [], end);
  for (const [j, g] of [a, b, c].entries())
    for (const e of g.updates) appendRevision(db, e, String(j), e.observed);
  assert.deepEqual(
    [cut, later, end].map((d) => graphAt(db, "I", d).edges[0].state),
    ["open", "withdrawn", "open"],
  );
  assert.notEqual(a.edges[0].id, c.edges[0].id);
  assert.equal(graphAt(db, "S", end).edges.length, 0);
});
test("A19 duplicate headlines, negative press, broadening and gaps", () => {
  const days = Array.from({ length: 30 }, (_, i) => "2026-01-" + String(i + 1).padStart(2, "0"));
  const series = (f) => Object.fromEntries(days.map((d, i) => [d, f(i)]));
  const articles = days.flatMap((d, i) => {
    const time = d + "T14:00:00Z",
      x = { title: "macro " + i, time, available: time, observed: time };
    const news = { ...x, title: "dental delay " + i };
    return i < 25 ? [x] : [x, news, news];
  });
  const input = {
    groups: [{ group: "industry", name: "dental", id: "d", members: ["A", "B", "C"] }],
    articles,
    prices: { SPY: series(() => 1) },
    amounts: {},
  };
  for (const s of ["A", "B", "C"]) {
    input.prices[s] = series((i) => (i > 24 ? 2 : 1));
    input.amounts[s] = series((i) => (i > 24 ? 100 : 10));
  }
  const calc = () => observeAll(panelFor(input, "2026-02-01T13:00:00Z", { edges: [] }))[0];
  const x = calc();
  assert.equal(x.recent.count, 5);
  assert.equal(x.press, false);
  assert.equal(x.flow, true);
  assert.equal(x.phase, "초기");
  input.articles = [];
  input.amounts = {};
  assert.equal(calc().phase, "미확인");
  assert.equal(transition({ lead: true }, { lead: false, press: false, flow: false }).phase, "소화 관찰");
});
test("A19 direction, simultaneous move, missing session and common exposure", () => {
  const path = [[edge("new", "a"), edge("a", "b")]];
  const obs = [0, 1, 2].flatMap((i) =>
    ["a", "b"].map((name) => ({
      name,
      session: String(i),
      members: ["X"],
      lead: i === 1,
      flow: name === "a" ? i === 2 : i === 0,
    })),
  );
  const trace = (rows) => tracePropagation(path, rows, ["0", "1", "2"])[0];
  assert.equal(trace(obs).delays.flow, -2);
  assert.equal(trace(obs).delays.lead, 0);
  assert.equal(trace(obs.filter((x) => x.session !== "1")).delays.flow, null);
  assert.deepEqual(trace(obs).shared, ["X"]);
});
test("A20 same purchase competes, independent spending and loss-making firms remain", (t) => {
  const a = answer([edge("new", "cold"), edge("new", "grid")]);
  const xs = [
    make("AAA", { theme: "cold" }),
    make("BBB", { theme: "cold" }),
    make("CCC", { theme: "grid", finance: { values: { loss: true } } }),
    make("DDD", { theme: "orphan" }),
  ];
  const r = run(dbFor(t), a, xs);
  assert.equal(r.top.length, 3);
  assert.ok(r.top.some((x) => x.symbol === "CCC"));
  assert.ok(r.top.some((x) => x.symbol === "DDD"));
  assert.equal(r.top.filter((x) => x.theme === "cold").length, 1);
  assert.deepEqual(
    run(dbFor(t), a, xs.reverse()).top.map((x) => x.symbol),
    r.top.map((x) => x.symbol),
  );
});
test("A21 personal source is not a public lead", (t) => {
  const db = dbFor(t);
  recordLead(db, "run", "seen", { symbol: "XXX", theme: "t", url: "https://x.com/private" }, cut);
  assert.equal(db.get("SELECT count(*) n FROM leads").n, 0);
});
test("A22 rotated queues, frozen input, cursor and fifth session confirmation", async () => {
  const a = graph([edge("new", "a"), edge("new", "b")]);
  assert.equal(planExpansion({ edges: a.edges }, cut, { ...limits, newEdgesPerRun: 1 }).paths.length, 1);
  const hints = selectHints(
    { industry: [{ follower: "X" }], theme: [{ follower: "X" }, { follower: "Y" }], publicEvent: [] },
    opts,
  );
  assert.equal(hints.themes.length, 2);
  assert.deepEqual(
    alternate([[1], [2]], 0, (x) => x),
    [],
  );
  assert.equal(
    await refreshUniverse({ read: async (n) => ({ rows: [], next: n + 1 }), persist: async () => {} }, 1, 2),
    3,
  );
  assert.deepEqual(firstLead([false, false, false, false, true, true]), ["confirmed", 5, 6]);
});

test("A22 a material contradiction affects only a later decision and the matching product", (t) => {
  const db = dbFor(t);
  const x = make("ABC", {
    evidence: [{ url: "https://example.org/source", day: "2026-01-01", quote: "text", fact: "trial" }],
  });
  const a = answer([edge("new", "services")]);
  const first = run(db, a, [x]);
  assert.equal(first.top.length, 1);
  assert.equal(first.followups.length, 1);
  const q = first.followups[0];
  const job = db.claim(q.key);
  db.finish(job, "done", null, () =>
    db.run(
      "INSERT INTO gap_results VALUES(?,?,?)",
      q.key,
      later,
      JSON.stringify({ ...q, verdict: "contradicted", proof: "match" }),
    ),
  );
  assert.equal(graphAt(db, "I", cut).questions.length, 0);
  const next = { ...view, id: "v2", prior: "v", cut: later, recorded: later };
  const packet = prepareDecision(
    db,
    next,
    a,
    tape,
    { ...fixed, view: "v2", cut: later, received: later, cases: [x, make("ALT", { product: "other" })] },
    opts,
  );
  const second = commit(db, next, packet, engine, later);
  assert.deepEqual(
    second.top.map((c) => c.symbol),
    ["ALT"],
  );
  assert.equal(second.alerts[0].symbol, "ABC");
  assert.equal(first.top[0].symbol, "ABC");
});
test("A18 rejected branch does not invalidate a separate customer", (t) => {
  const db = dbFor(t);
  const a = answer([edge("new", "a"), edge("a", "b")]);
  const r = run(db, a, [make("AAA", { theme: "b" })]);
  assert.equal(r.top.length, 1);
  const past = graphAt(db, "I", cut);
  const change = graph(
    [],
    past.edges,
    [
      {
        proof: { status: "match" },
        revision: "withdrawal",
        url: "https://example.org/b",
        replacesUrl: event.url,
      },
    ],
    later,
  );
  assert.equal(change.affected.length, 2);
  assert.equal(change.paths.length, 0);
  assert.equal(graphAt(db, "I", cut).edges[0].state, "open");
});
