import { strict as assert } from "node:assert";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { hash, peers, priceState, rules, type Source } from "./domain.ts";
import { review, select } from "./engine.ts";
import { evaluate } from "./evaluate.ts";
import { board, type Tape } from "./market.ts";
import { project } from "./store.ts";
import { adjudicate, type Proof, verify } from "./verification.ts";

function date(i: number) {
  return new Date(Date.UTC(2025, 0, i + 1)).toISOString().slice(0, 10);
}
function panel(): Tape {
  return Object.fromEntries(
    Array.from({ length: 61 }, (_, i) => [
      date(i),
      Object.fromEntries(["SPY", ...peers].map((k) => [k, 100])),
    ]),
  );
}
function event(id: string, i = 19): Source {
  return {
    id,
    source: "nvidia",
    url: `https://nvidianews.nvidia.com/news/${id}`,
    day: date(i),
    title: "AI infrastructure",
    instant: null,
    observed: date(60),
    digest: hash(id),
    summary: "Deployment",
  };
}
const grid = rules.filter((x) => x.key === "compute");
test("Flat prices still lead to downstream and outside-watchlist research", () => {
  const r = select([event("a")], panel(), grid).routes[0];
  assert.ok(r);
  assert.equal(r.status, "watch");
  assert.equal(r.rs, 0);
  assert.ok(r.firms.some((x) => x.role === "목록 밖 조사"));
  assert.equal(r.priced, "unknown");
  assert.equal(verify(r, "ETN", []).eligible, false);
});
test("Unknown industry goes to exploration and a replaceable plugin adds a path", () => {
  const a = { ...event("a"), title: "Thermal storage" };
  assert.equal(select([a], panel()).intake[0]?.kind, "unmapped");
  const template = grid[0];
  assert.ok(template);
  const newRule = { ...template, key: "cooling", match: /thermal/i, demand: "heat exchange" };
  const result = select([a], panel(), [...grid, newRule], (r) => ({
    ...review(r),
    counter: "spare capacity",
  }));
  assert.equal(result.routes[0]?.review.counter, "spare capacity");
  assert.equal(select([a], panel(), [newRule], null).routes[0]?.status, "missing-review");
});
test("A later edit cannot change earlier candidates or bypass the next-session delay", () => {
  const a = { ...event("late"), availableDay: date(24) };
  const t = panel();
  assert.equal(select([a], t, grid).routes[0]?.day, date(25));
  const prefix = Object.fromEntries(Object.entries(t).slice(0, 25));
  assert.equal(select([a], prefix, grid).routes.length, 0);
});
test("Changing prices after the cutoff never changes the frozen candidates", () => {
  const t = panel(),
    a = event("a");
  const before = select([a], t, grid);
  for (let i = 21; i < 40; i++) t[date(i)] = { ...t[date(i)], GRID: 180 };
  const after = select([a], t, grid);
  assert.deepEqual(before.routes, after.routes);
  assert.equal(evaluate(before, panel(), [5]).all.hits, 0);
  assert.equal(evaluate(after, t, [5]).all.hits, 1);
});
test("Ten syndicated articles are one origin and correction preserves the initial version", () => {
  const a = event("a");
  const x = select(
    [
      a,
      ...Array.from({ length: 10 }, (_, i) => ({ ...event(`copy${i}`), origin: a.url })),
      { ...event("z", 25), supersedes: a.id },
    ],
    panel(),
    grid,
  );
  assert.equal(x.intake.filter((k) => k.kind === "duplicate").length, 10);
  assert.equal(x.routes.length, 1);
  assert.equal(x.intake.find((k) => k.kind === "challenge")?.topic, x.routes[0]?.cycle);
});
test("First entry on day 5 needs day 6, loss of leadership and late resurgence remain temporary", () => {
  const t = panel(),
    research = select([event("a")], t, grid);
  for (const i of [25, 26]) t[date(i)] = { ...t[date(i)], GRID: 113 };
  const cut = Object.fromEntries(Object.entries(t).slice(0, 26));
  assert.equal(evaluate(research, cut, [21]).all.graded, 0);
  const r = evaluate(research, t, [5, 63]).rows[0];
  assert.equal(r?.entry, 5);
  assert.equal(r?.confirmed, 6);
  assert.equal(r?.returns[63], null);
  t[date(22)] = { ...t[date(22)], GRID: 115 };
  assert.equal(evaluate(research, t, [5]).all.temporary, 1);
});
test("Already leading, stale panel and overlapping signals are not discoveries", () => {
  const t = panel();
  assert.equal(select([event("a"), event("b", 22)], t, grid).routes[1]?.status, "overlap");
  t[date(20)] = { ...t[date(20)], GRID: 125 };
  assert.equal(select([event("a")], t, grid).routes[0]?.status, "already-leading");
  t[date(20)] = { SPY: 100 };
  assert.equal(board(t[date(0)], t[date(20)]), null);
  assert.equal(select([event("a")], t, grid).routes[0]?.status, "missing-price");
});
test("Independent supplier evidence, contradictory self supply and later corrections stay scoped", () => {
  const base: Proof = {
    id: "a",
    origin: "p",
    edge: "chip",
    issuer: "AMD",
    asOf: date(1),
    kind: "confirmation",
  };
  const duplicate = { ...base, id: "b" };
  const facts: Proof[] = [
    base,
    duplicate,
    { ...base, id: "c", origin: "q", asOf: date(3) },
    { ...base, id: "d", kind: "selfSupply", asOf: date(5) },
    { ...base, id: "e", kind: "correction", replaces: "d", asOf: date(7) },
  ];
  const get = (day: number) => adjudicate(["chip", "security"], "AMD", facts, date(day)).map((x) => x.state);
  assert.deepEqual(get(2), ["inferred", "inferred"]);
  assert.deepEqual(get(4), ["supported", "inferred"]);
  assert.deepEqual(get(6), ["conflict", "inferred"]);
  assert.deepEqual(get(8), ["supported", "inferred"]);
});
test("Small issuer needs cash through catalyst, independent proof and intact forecasts", () => {
  const x = select([event("a")], panel(), grid).routes[0];
  assert.ok(x);
  const facts: Proof[] = [x.rule.demand, x.rule.via, "ETN"].map((edge, i) => ({
    id: String(i),
    origin: "filing",
    kind: "contract",
    edge,
    issuer: "ETN",
    asOf: date(5),
  }));
  const good = {
    price: 0.2,
    mentions: 0.1,
    forecasts: 0.3,
    runwayDays: 100,
    catalystDays: 90,
    dilutionVerified: true,
    customerRiskChecked: true,
    liquid: true,
    debtChecked: true,
  };
  assert.equal(verify(x, "ETN", facts, good).eligible, true);
  for (const update of [
    { runwayDays: 80 },
    { dilutionVerified: false },
    { forecasts: null },
    { liquid: false },
  ])
    assert.equal(verify(x, "ETN", facts, { ...good, ...update }).eligible, false);
  assert.equal(priceState(0.91, 0.85, 0.34), "crowded");
  assert.equal(priceState(0.1, 0.6, 0.1), "spreading");
});
test("New cycle does not replace past evidence; SQLite has two time horizons and zero orders", () => {
  const t = panel(),
    data = select([event("a"), event("b", 45)], t, grid);
  assert.equal(data.routes[1]?.phase, "neglected");
  assert.equal(data.routes[1]?.previous, data.routes[0]?.cycle);
  const db = new DatabaseSync(":memory:");
  try {
    project(db, "fixture", data, t, []);
    for (const [name, count] of [
      ["thesis", 4],
      ["paper_order", 0],
      ["decision", 0],
      ["research_run", 2],
      ["premise", 12],
    ])
      assert.equal(db.prepare(`SELECT count(*) n FROM ${name}`).get()?.n, count);
    assert.equal(db.prepare("SELECT halted FROM authority").get()?.halted, 1);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
  }
});
test("Correction schedules only affected premises and never deletes original watch versions", () => {
  const t = panel();
  const first = event("power");
  const other = { ...event("security", 20), title: "AI agents" };
  const revised = { ...event("correction", 23), supersedes: "power", title: "withdrawn" };
  const data = select(
    [first, other, revised],
    t,
    rules.filter((r) => ["compute", "agents"].includes(r.key)),
  );
  const db = new DatabaseSync(":memory:");
  try {
    project(db, "correction", data, t, []);
    assert.equal(
      db.prepare("select count(*) n from premise where scope='GRID' and state='review'").get()?.n,
      6,
    );
    assert.equal(
      db.prepare("select count(*) n from premise where scope='CIBR' and state='open'").get()?.n,
      6,
    );
    assert.equal(db.prepare("select count(*) n from thesis_version").get()?.n, 4);
  } finally {
    db.close();
  }
});
