import assert from "node:assert/strict";
import test from "node:test";
import { evaluate, grade } from "./grade.mjs";
import { metrics } from "./layers/rotation.mjs";
import { execute, profile } from "./pipeline.mjs";
import { symbols, universe } from "./prices.mjs";
import { agents } from "./research.mjs";
import { history, open, record } from "./store.mjs";

const dates = Array.from({ length: 280 }, (_, i) =>
  new Date(Date.UTC(2024, 0, i + 1)).toISOString().slice(0, 10),
);
const prices = Object.fromEntries(
  symbols.map((s, i) => [s, Object.fromEntries(dates.map((d, j) => [d, 100 + (i * j) / 100]))]),
);
const market = { dates, prices, date: dates.at(-1) };
const context = { market, universe };
test("wireless and space use active listings only", () => {
  assert.equal(universe.find((row) => row.name === "무선 인프라")?.id, "NXTG");
  assert.ok(symbols.includes("NXTG"));
  assert.ok(!symbols.includes("IRDM") && !symbols.includes("SIXG"));
  assert.ok(universe.find((row) => row.id === "UFO").members.includes("RKLB"));
});
test("independent profiles and composed allocation", async () => {
  const a = await execute(profile("rotation"), context);
  const b = await execute(profile("combined"), context);
  const c = await execute(profile("manager"), context);
  assert.deepEqual(a.ideas, b.ideas);
  assert.equal(a.ideas.stocks.length, 10);
  assert.equal(a.rotation.rows.length, 43);
  assert.equal(a.ideas.sector.length, 3);
  assert.equal(new Set(a.ideas.stocks.map((x) => x.id)).size, 10);
  assert.equal(b.allocation.cash, 0.25);
  assert.equal(Object.keys(b.allocation.weights)[0], a.ideas.stocks[0].id);
  assert.deepEqual(Object.keys(c), ["allocation"]);
});
test("missing dependencies, duplicate outputs and traversal fail", async () => {
  await assert.rejects(execute({ layers: [{ plugin: "discovery" }] }, context), /requires/);
  await assert.rejects(
    execute({ layers: [...profile("manager").layers, ...profile("manager").layers] }, context),
    /duplicate/,
  );
  assert.throws(() => profile("../foo"));
});
test("agent allowlist excludes all other agents", async () => {
  assert.deepEqual(
    (await agents(["trend"])).agents.map((x) => x.name),
    ["trend"],
  );
  await assert.rejects(agents(["unknown"]));
});
test("no forward data in features, no stale price substitution", () => {
  const id = "XLK";
  const partial = { ...prices[id] };
  const before = metrics(market, id, 200);
  partial[dates[250]] = 1e6;
  delete partial[dates.at(-1)];
  const alt = { ...market, prices: { ...prices, [id]: partial } };
  assert.deepEqual(metrics(alt, id, 200), before);
  assert.equal(metrics(alt, id), null);
});
test("append-only forecasts, first later close and frozen grades", () => {
  const db = open(":memory:");
  const ids = ["XLK", "XLF", "XLE"];
  const call = {
    issued: `${dates[0]}T20:00:00Z`,
    sector: ids,
    baseline: ids,
    universe: ids.map((id) => [id, "sector"]),
  };
  assert.equal(record(db, "a", "weekly", "w", call, call.issued), 1);
  assert.equal(record(db, "a", "weekly", "w", {}), 0);
  assert.equal(history(db, "a", "weekly")[0].sector.length, 3);
  assert.equal(grade({ ...market, dates: dates.slice(0, 6) }, call, 5), undefined);
  const a = evaluate(db, "a", market, [5, 20, 60]);
  assert.equal(a[0].from, dates[1]);
  assert.equal(a[0].to, dates[6]);
  assert.equal(a[0].scores.sector.hits, 3);
  assert.equal(a[2].to, dates[61]);
  assert.deepEqual(evaluate(db, "a", { ...market, prices: {} }, [5, 20, 60]), a);
  db.close();
});
test("outlook can use a mock engine and refuses invalid tickers", async () => {
  const cfg = profile("rotation");
  const initial = await execute(cfg, context);
  const run = (text) =>
    execute(
      { layers: [{ plugin: "outlook", options: cfg.research }] },
      {
        initial,
        ask: async (question) => {
          assert.ok(question.includes(cfg.research.agents.join(", ")));
          return { complete: true, text };
        },
      },
    );
  assert.equal((await run("PICKS: XLK XLI XLC")).outlook.complete, true);
  for (const t of ["XLK XLI XLI", "XLK XLI ZZZ", "XLK XLI XLC XLU"]) {
    assert.deepEqual((await run(`PICKS: ${t}`)).outlook.sector, []);
  }
});

import { leadership } from "./flow.mjs";

test("flow compares the same SPY dates and keeps missing quotes empty", () => {
  const rows = [{ id: "XLK" }];
  const flow = leadership(market, rows);
  assert.equal(flow.dates.length, 10);
  assert.equal(flow.dates[0], dates.at(-46));
  assert.equal(flow.dates[9], market.date);
  for (const n of [5, 20, 63]) {
    const v = metrics(market, "XLK");
    assert.equal(flow.values.XLK[n][9], Number((v[`r${n}`] - metrics(market, "SPY")[`r${n}`]).toFixed(4)));
  }
  const partial = { ...prices.XLK };
  delete partial[dates.at(-21)];
  assert.equal(leadership({ ...market, prices: { ...prices, XLK: partial } }, rows).values.XLK[20][9], null);
});

import { brief, parseBrief } from "./brief.mjs";
import { detect } from "./layers/changes.mjs";

test("changes require a transition and material change on matched series", () => {
  const rows = ["a", "b", "c", "d", "missing"].map((id, i) => ({
    id,
    group: i === 2 ? "theme" : "sector",
    phase: "주도",
    rs: 3,
  }));
  const before = new Map([
    ["a", { phase: "회복", rs: -1 }],
    ["b", { phase: "회복", rs: -0.5 }],
    ["c", { phase: "회복", rs: -1 }],
    ["d", { phase: "주도", rs: 12 }],
  ]);
  const s = detect(rows, before, { sector: 4, theme: 8 });
  assert.deepEqual(
    s.events.map((x) => x.id),
    ["a"],
  );
  assert.deepEqual([s.total, s.wasAbove, s.above], [3, 1, 3]);
});
test("daily brief deduplicates and never reuses stale explanations", async () => {
  const db = open(":memory:");
  let calls = 0;
  const ask = async () => {
    calls++;
    return {
      complete: true,
      text: JSON.stringify({ headline: "시장 강세 축소", why: "일부만 상승", watch: "확산 여부" }),
    };
  };
  const data = {
    date: "2026-12-21",
    from: "2026-12-14",
    events: [{ id: "SMH", phase: "주도" }],
    evidence: [],
  };
  const run = (diff = {}) => brief(db, "r", { ...data, ...diff }, { enabled: true }, ask);
  assert.equal((await run({ events: [] })).status, "quiet");
  assert.equal((await run()).status, "ok");
  assert.equal((await run()).status, "ok");
  assert.equal((await run({ total: 7 })).status, "revised");
  assert.equal((await run({ date: "2026-12-22" })).status, "repeat");
  assert.equal(calls, 1);
  assert.throws(() => parseBrief('{"headline":"<script>"}'));
  const failed = () =>
    brief(db, "fail", data, { enabled: true }, async () => {
      calls++;
      throw Error("no model");
    });
  assert.equal((await failed()).status, "unavailable");
  await failed();
  assert.equal(calls, 2);
  db.close();
});

import { budgeted, routing, usage } from "./control.mjs";
import { reviewV2 } from "./grade.mjs";
import { issue, parse, snapshot } from "./predict.mjs";
import { registry, transitions } from "./registry.mjs";

test("legacy null is repaired only after complete prices, original stays intact", () => {
  const db = open(":memory:");
  const call = { sector: ["XLK"], universe: [["XLK", "sector"]], issued: dates[0] + "T20:00:00Z" };
  record(db, "p", "weekly", "w", call, call.issued);
  const missing = structuredClone(market);
  delete missing.prices.XLK[dates[6]];
  record(db, "p", "grade-weekly", "w/5", grade(missing, call, 5));
  const check = (m) => evaluate(db, "p", m, [5])[0];
  assert.ok(check(missing).pending);
  assert.ok(check({ ...market, provisional: dates[6] }).pending);
  assert.equal(history(db, "p", "repair-weekly").length, 0);
  const final = check(market);
  assert.equal(final.scores.sector.hits, 1);
  assert.equal(history(db, "p", "grade-weekly")[0].scores.sector.excess, null);
  assert.deepEqual(check(missing), final);
  db.close();
});
test("weekly priority, event routes and deduplication", () => {
  const route = (ids, w = false, previous = []) =>
    routing(
      { events: ids.map((id) => ({ id, group: id === "XLK" ? "sector" : "theme", phase: "up" })) },
      w,
      previous,
    ).name;
  assert.equal(route([], true), "forecast");
  assert.equal(route(["XLF", "XLU"]), "macro");
  assert.equal(route(["GRID", "SMH"]), "supply");
  assert.equal(route(["XLK"]), "rotation");
  assert.equal(route(["SMH"]), "brief");
  assert.equal(route(["SMH"], false, ["SMH-up"]), "monitor");
});
test("shared token reservations, duplicate prevention and failure accounting", async () => {
  const db = open(":memory:");
  const run = (id, fn) =>
    budgeted(
      db,
      {
        id,
        route: "test",
        date: dates[0],
        options: { tokens: 10 },
        limits: { day: 20, week: 20, month: 20 },
      },
      fn,
    );
  await run("a", () => ({ usage: { inputTokens: 2, outputTokens: 3 }, status: "completed" }));
  await assert.rejects(run("a", assert.fail), /duplicate/);
  await assert.rejects(
    run("b", () => {
      throw Error("offline");
    }),
    /offline/,
  );
  assert.deepEqual(usage(db).spent, { day: 15, week: 15, month: 15 });
  await assert.rejects(run("c", assert.fail), /budget day/);
  db.close();
});
test("three horizons share an entry with controls and maintain separate hypotheses", async () => {
  const db = open(":memory:"),
    cfg = profile("rotation"),
    results = await execute(cfg, context),
    f = results.forecast;
  const ai = f.quant.map((q) => ({
    h: q.h,
    sector: f.baseline,
    theme: q.theme[0],
    stock: f.stocks[0],
    reason: "근거",
    thesis: "가설",
    catalyst: "촉매",
    invalidation: "철회",
  }));
  assert.throws(() => parse(JSON.stringify(ai.map((a) => ({ ...a, sector: Array(3).fill("XLK") }))), f));
  const invoke = async (prompt, opt) => {
    assert.equal((await agents(opt.agents, opt.skills)).agents.length, 3);
    return { complete: true, answer: JSON.stringify(ai), status: "completed" };
  };
  await issue(db, "p", cfg, results, universe, true, invoke);
  await issue(db, "p", cfg, results, universe, true, assert.fail);
  const { calls, ledger } = registry(db, "p", market, cfg);
  assert.equal(ledger.jobs.length, 1);
  assert.equal(history(db, "p", "hypothesis").length, 15);
  assert.equal(calls[0].configHash, snapshot(cfg, f, universe).configHash);
  const grades = reviewV2(db, "test", market, [{ ...calls[0], issued: dates[0] + "T20:00:00Z" }]);
  assert.deepEqual(
    grades.map((g) => g.h),
    [5, 20, 60],
  );
  for (const g of grades) {
    assert.equal(g.from, dates[1]);
    assert.equal(g.to, dates[g.h + 1]);
    assert.equal(g.status, "확정");
    assert.deepEqual(g.scores.sector, g.scores.baseline);
  }
  const [a, b] = f.baseline;
  const delta = transitions({ ai: [{ ...ai[0], sector: [b, a, "NEW"] }] }, calls[0]);
  assert.deepEqual(
    delta.map((x) => x.state),
    ["강화", "약화", "신규", "철회", "유지", "유지"],
  );
  db.close();
});
test("budget refusal leaves quant controls, no automatic weekly retry", async () => {
  const db = open(":memory:"),
    cfg = profile("rotation"),
    results = await execute(cfg, context);
  cfg.v2.limits.day = 0;
  let attempts = 0;
  const invoke = () => {
    attempts++;
  };
  const first = await issue(db, "q", cfg, results, universe, false, invoke);
  assert.equal(first.failure, "budget day");
  assert.equal(first.quant.length, 3);
  assert.equal(first.ai, undefined);
  const next = await issue(
    db,
    "q",
    cfg,
    { ...results, forecast: { ...results.forecast, date: "2024-10-07" }, changes: { events: [] } },
    universe,
    false,
    invoke,
  );
  assert.equal(next.route.name, "monitor");
  assert.equal(attempts, 0);
  assert.equal(usage(db).jobs.length, 0);
  db.close();
});

import { recentRuns, startMonitor } from "./monitor.mjs";
import { countStep } from "./research.mjs";

test("monitor distinguishes interrupted and failed runs without counting dashboard views", () => {
  const db = open(":memory:");
  startMonitor(db, "rotation", "view");
  startMonitor(db, "combined", "scheduled");
  assert.equal(recentRuns(db, "rotation").length, 0);
  const run = startMonitor(db, "rotation", "scheduled");
  assert.equal(recentRuns(db, "rotation")[0].status, "종료 미확인");
  record(db, "rotation", "ops-end", run.start, run);
  assert.equal(recentRuns(db, "rotation")[0].status, "실패");
  db.close();
});
test("agent tokens count model steps once and include set-aside usage", async () => {
  const db = open(":memory:"),
    main = { name: "main" },
    risk = { name: "risk" };
  const usageStep = { inputTokens: 12, outputTokens: 6 };
  countStep(main, { type: "usage.updated", usage: usageStep });
  countStep(main, { type: "model.step.completed", usage: usageStep, setAside: usageStep });
  countStep(risk, { type: "model.step.completed", usage: usageStep });
  assert.deepEqual([main.steps, main.input, main.output], [1, 24, 12]);
  await budgeted(
    db,
    {
      id: "foo",
      date: dates[0],
      route: "test",
      limits: { day: 100, week: 100, month: 100 },
      options: { tokens: 80 },
    },
    () => ({ runs: { main, risk }, usage: { inputTokens: 36, outputTokens: 18 } }),
  );
  const ledger = usage(db);
  assert.equal(ledger.spent.day, 54);
  assert.deepEqual(
    ledger.jobs[0].details.map((a) => a.input + a.output),
    [36, 18],
  );
  db.close();
});

import { checkSnapshot } from "./pages.mjs";

test("public deployment requires a complete rotation snapshot without local data", () => {
  const data = {
    id: "rotation",
    date: dates[0],
    flow: {},
    rotation: { rows: Array(11).fill({ group: "sector" }) },
    v2: { calls: [{}] },
  };
  const snapshot = () => "window.radarData=" + JSON.stringify(data) + ";\nshowRadar(window.radarData)";
  assert.equal(checkSnapshot(snapshot()), dates[0]);
  for (const value of ["Bearer abcdefghijkl", "/Users/example", "refresh_token", "person@example.com"])
    assert.throws(() => checkSnapshot(snapshot() + value));
  data.v2.ledger = {};
  assert.throws(() => checkSnapshot(snapshot()));
  delete data.v2.ledger;
  data.rotation.rows.pop();
  assert.throws(() => checkSnapshot(snapshot()));
});
