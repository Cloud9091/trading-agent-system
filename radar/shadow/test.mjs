import assert from "node:assert/strict";
import test from "node:test";
import { grade } from "../grade.mjs";
import { execute, profile } from "../pipeline.mjs";
import { universe } from "../prices.mjs";
import { sample, sectors } from "./collect.mjs";
import { candidates, drivers, evaluateDay } from "./model.mjs";
import { ids } from "./replay.mjs";
import { measure, methods, summarize } from "./score.mjs";
import { monthlyState, parseRates, parseVix } from "./sources.mjs";

const dates = Array.from({ length: 250 }, (_, i) =>
  new Date(Date.UTC(2023, 0, i + 1)).toISOString().slice(0, 10),
);
const prices = Object.fromEntries(
  ids.map((id, j) => [
    id,
    Object.fromEntries(
      dates.map((d, i) => [d, 100 + j + i * 0.02 + Math.sin(i * 0.1 + j) + Math.cos(j * i * 0.03)]),
    ),
  ]),
);
const m = { dates, prices, provisional: dates.at(-1) };
test("B and A reproduce v2 production rankings and returns", async () => {
  const i = 150,
    found = evaluateDay(m, i);
  const r = await execute(profile("rotation"), {
    market: { ...m, date: dates[i], dates: dates.slice(0, i + 1) },
    universe,
  });
  for (const s of found.sets) {
    assert.deepEqual(s.A, r.forecast.baseline);
    assert.deepEqual(s.B, r.forecast.quant.find((x) => x.h === s.h).sector);
    const row = measure(m, i, s);
    for (const key of methods) {
      assert.equal(new Set(s[key]).size, 3);
      const g = grade(
        m,
        { issued: dates[i] + "T22:00:00Z", sector: s[key], universe: sectors.map((x) => [x.id, x.group]) },
        s.h,
      );
      assert.equal(row.from, g.from);
      assert.equal(row.to, g.to);
      assert.equal(row[key].excess, g.scores.sector.excess);
      assert.equal(row[key].hits, g.scores.sector.hits);
    }
  }
  const pool = candidates(m, i, found, r.ideas);
  assert.ok(pool.length > 10);
  assert.equal(pool.length, new Set(pool.map((x) => x.id)).size);
});
test("future data and same-day reference closes cannot alter ranking", () => {
  const changed = structuredClone(m);
  for (const id of ids)
    for (let i = sample.includes(id) ? 151 : 150; i < dates.length; i++) changed.prices[id][dates[i]] = 1e8;
  assert.deepEqual(evaluateDay(m, 150), evaluateDay(changed, 150));
  assert.equal(drivers(m, 150).real, prices.TC_10YEAR[dates[149]]);
  for (const date of dates.slice(147, 150)) delete changed.prices.VIX[date];
  assert.ok(evaluateDay(changed, 150).state.missing.includes("volatility"));
});
test("missing prices, provisional exits and insufficient samples cannot pass", () => {
  const s = evaluateDay(m, 150).sets[0];
  assert.equal(measure({ ...m, provisional: dates[156] }, 150, s), undefined);
  assert.equal(measure({ ...m, prices: { ...prices, XLK: {} } }, 150, s), undefined);
  assert.equal(summarize([measure(m, 150, s)], 5).pass, false);
  assert.equal(summarize([], 5).pass, false);
});
test("reference parsers preserve dates and reject stale and future monthly rows", () => {
  const d = "2025-01-02";
  assert.equal(
    parseRates("<d:NEW_DATE>" + d + "T00:00:00</d:NEW_DATE><d:BC_2YEAR>4.25</d:BC_2YEAR></entry>", [
      "BC_2YEAR",
    ]).BC_2YEAR[d],
    4.25,
  );
  assert.equal(parseVix("01/02/2025,1,2,3,14")[d], 14);
  const csv = "date,UNRATE\n2024-01-01,4\n2025-01-01,5\n2025-04-01,7";
  assert.equal(monthlyState(csv, "2025-02-01").UNRATE.yoy, 1);
  assert.deepEqual(monthlyState(csv, "2026-02-01"), {});
});

import { history, open, record } from "../store.mjs";
import { dashboardShadow, gradeShadow, saveVintage, vintage } from "./live.mjs";

test("vintages only expose values already observed at a given timestamp", () => {
  const db = open(":memory:");
  saveVintage(db, "x", { a: 1 }, dates[1]);
  saveVintage(db, "x", { a: 2 }, dates[2]);
  saveVintage(db, "x", { a: 2 }, dates[3]);
  assert.equal(vintage(db, "x", dates[0]), undefined);
  assert.equal(vintage(db, "x", dates[1]).payload.a, 1);
  assert.equal(vintage(db, "x", dates[3]).observed, dates[2]);
  db.close();
});
test("live evaluation starts at issuance plus one session, freezes outcomes, hides local inputs", () => {
  const db = open(":memory:"),
    call = evaluateDay(m, 150);
  record(
    db,
    "rotation",
    "shadow",
    dates[150],
    { ...call, conditions: [], config: "1" },
    dates[151] + "T22:00:00Z",
  );
  gradeShadow(db, m);
  gradeShadow(db, m);
  const grades = history(db, "rotation", "shadow-grade");
  assert.equal(grades.length, 3);
  for (const g of grades) {
    assert.equal(g.from, dates[152]);
    assert.equal(g.to, dates[152 + g.h]);
  }
  assert.equal(dashboardShadow(db, m, true).call, undefined);
  assert.equal(dashboardShadow(db, m, false).call.date, dates[150]);
  db.close();
});
