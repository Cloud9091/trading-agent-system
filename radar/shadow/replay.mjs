import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { horizons } from "../layers/forecast.mjs";
import { folder, sample } from "./collect.mjs";
import { evaluateDay } from "./model.mjs";
import { measure, summarize } from "./score.mjs";
export const ids = [...sample, "VIX", "BC_2YEAR", "BC_10YEAR", "TC_10YEAR"];
export const hash = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
export function archive() {
  const prices = Object.fromEntries(
    ids.map((id) => [id, JSON.parse(readFileSync(folder + id + ".json")).series]),
  );
  const dates = Object.keys(prices.SPY).sort();
  return { dates, prices, provisional: dates.at(-1), date: dates.at(-1) };
}
export function replay(m, start, end) {
  const rows = [],
    missing = {},
    days = [];
  for (let i = 129; i < m.dates.length; i++) {
    const d = m.dates[i];
    if (d < start || d > end) continue;
    const day = evaluateDay(m, i);
    if (!day?.sets) {
      for (const id of day?.state.missing ?? ["universe"]) missing[id] = (missing[id] ?? 0) + 1;
      continue;
    }
    days.push(day);
    for (const set of day.sets) {
      const row = measure(m, i, set);
      if (row && row.to <= end) rows.push({ ...row, regime: day.state.risk });
    }
  }
  const overlap = {};
  for (const key of ["B", "F"])
    overlap[key] = [
      [0, 1],
      [1, 2],
      [0, 2],
    ].map(([a, b]) => days.filter((d) => d.sets[a][key].every((id) => d.sets[b][key].includes(id))).length);
  const stats = horizons.map((h) =>
    summarize(
      rows.filter((r) => r.h === h),
      h,
    ),
  );
  const regimes = horizons.flatMap((h) =>
    ["위험 선호", "혼조", "위험 회피"].map((state) => {
      const subset = rows.filter((r) => r.h === h && r.regime === state);
      const metrics = Object.fromEntries(
        ["A", "B", "D", "F"].map((k) => [
          k,
          subset.length ? subset.reduce((s, r) => s + r[k].excess, 0) / subset.length : null,
        ]),
      );
      return { h, state, n: subset.length, ...metrics };
    }),
  );
  return { start, end, missing, days: days.length, overlap, stats, regimes, rows };
}
if (import.meta.main) {
  const m = archive();
  const ranges = {
    dev: ["2019-01-01", "2024-12-31"],
    test: ["2025-01-01", "2026-04-28"],
    recent: ["2026-04-29", "2026-12-21"],
  };
  const report = {
    input: hash(m),
    implementation: hash(
      [
        "model.mjs",
        "score.mjs",
        "baseline.json",
        "../universe.txt",
        "../layers/rotation.mjs",
        "../layers/forecast.mjs",
      ].map((f) => readFileSync(new URL(f, import.meta.url), "utf8")),
    ),
    protocol: hash(readFileSync(new URL("protocol.md", import.meta.url), "utf8")),
  };
  for (const [key, range] of Object.entries(ranges)) {
    if (process.argv.includes("--dev") && key !== "dev") continue;
    const { rows, ...info } = replay(m, ...range);
    report[key] = info;
    console.log(key, info.days, info.missing, info.overlap);
    for (const s of info.stats)
      console.log(s.h, s.n, s.blocks, ...["A", "B", "P", "F"].map((k) => s[k]?.excess.toFixed(3)), s.pass);
    writeFileSync(folder + key + "-observations.json", JSON.stringify(rows));
  }
  if (report.test) {
    report.promote = report.test.stats.every((s) => s.pass);
    writeFileSync(folder + "report.json", JSON.stringify(report, null, 2));
    if (process.argv.includes("--gate") && !report.promote) process.exitCode = 2;
  }
}
