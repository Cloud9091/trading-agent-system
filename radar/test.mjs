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
          assert.match(question, /trend/);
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
