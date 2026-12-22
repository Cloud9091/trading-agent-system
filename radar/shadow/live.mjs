import { existsSync, readFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { ny } from "../prices.mjs";
import { history, record } from "../store.mjs";
import { download, factors, folder, sectors } from "./collect.mjs";
import { candidates, evaluateDay } from "./model.mjs";
import { hash } from "./replay.mjs";
import { measure, summarize } from "./score.mjs";
import { monthly, reference } from "./sources.mjs";

const key = "rotation";
export function saveVintage(db, group, data, at = new Date().toISOString()) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS vintages (source TEXT, observed TEXT, digest TEXT, payload BLOB, PRIMARY KEY(source,observed))",
  );
  const digest = hash(data);
  const latest = db
    .prepare("SELECT digest FROM vintages WHERE source=? ORDER BY observed DESC LIMIT 1")
    .get(group);
  if (latest?.digest !== digest)
    db.prepare("INSERT INTO vintages VALUES(?,?,?,?)").run(group, at, digest, gzipSync(JSON.stringify(data)));
  return digest;
}
export function vintage(db, source, at) {
  const row = db
    .prepare("SELECT * FROM vintages WHERE source=? AND observed<=? ORDER BY observed DESC LIMIT 1")
    .get(source, at);
  if (row) return { ...row, payload: JSON.parse(gunzipSync(row.payload)) };
}
export function archivePrices(db) {
  const days = db.prepare("SELECT day FROM prices WHERE symbol='SPY' ORDER BY day DESC LIMIT 132").all();
  if (!days.length) return;
  const rows = db
    .prepare("SELECT day,symbol,close FROM prices WHERE day>=? ORDER BY day,symbol")
    .all(days.at(-1).day);
  return saveVintage(db, "Yahoo daily", rows);
}
export async function observe(db, m, results) {
  const date = m.date;
  const pricesHash = archivePrices(db);
  if (history(db, key, "shadow").some((r) => r.period === date)) return;
  const years = [...new Set(m.dates.slice(-132).map((d) => +d.slice(0, 4)))];
  const extra = {};
  const [ref, monthlyData, failed] = await Promise.all([
    reference(years),
    monthly(date).catch(() => ({})),
    download(factors, m.dates.at(-132), date, (id, series) => {
      extra[id] = series;
    }),
  ]);
  if (failed.length) throw Error("shadow factors unavailable " + failed.join(","));
  const prices = Object.fromEntries(
    Object.entries({ ...ref, ...extra }).map(([k, v]) => [
      k,
      Object.fromEntries(Object.entries(v).filter(([d]) => d >= m.dates.at(-132) && d <= date)),
    ]),
  );
  const at = new Date().toISOString();
  const references = saveVintage(db, "Treasury Cboe Yahoo factors", prices, at);
  const monthlyHash = saveVintage(db, "FRED current vintage", monthlyData, at);
  const full = { ...m, prices: { ...m.prices, ...prices } };
  const i = m.dates.length - 1;
  const day = evaluateDay(full, i);
  if (!day?.sets) throw Error("shadow missing " + (day?.state.missing ?? ["universe"]).join(","));
  for (const [j, s] of day.sets.entries()) {
    if (hash(s.B) !== hash(results.forecast.quant[j].sector) || hash(s.A) !== hash(results.forecast.baseline))
      throw Error("baseline drift");
  }
  const pool = candidates(m, i, day, results.ideas);
  const coverage = day.rows.map((r) => ({
    id: r.id,
    n: r.count,
    total: sectors.find((x) => x.id === r.id).members.length,
  }));
  const prior = history(db, key, "shadow")[0];
  const signals = day.state.signals;
  const change =
    prior && day.state.risk !== prior.state.risk ? prior.state.risk + " → " + day.state.risk : null;
  const conditions = day.sets.flatMap((s) =>
    s.F.filter((id) => !s.A.includes(id)).map((id) => ({ id, h: s.h, criterion: "top3" })),
  );
  record(db, key, "shadow", date, {
    ...day,
    version: "3.0-shadow.1",
    pool,
    coverage,
    change,
    conditions,
    asOf: at,
    referenceCutoff: m.dates.at(-2),
    pricesHash,
    references,
    monthlyHash,
    monthlyData,
    signals,
    sources: ["Yahoo", "US Treasury", "Cboe", "FRED"],
    releaseTime: null,
    config: hash({
      sectors,
      factors,
      code: ["model.mjs", "baseline.json", "protocol.md"].map((f) =>
        readFileSync(new URL(f, import.meta.url), "utf8"),
      ),
    }),
  });
}
export function gradeShadow(db, m) {
  const saved = new Set(history(db, key, "shadow-grade").map((r) => r.period));
  for (const call of history(db, key, "shadow")) {
    const issuedDay = ny(new Date(call.issued));
    const start = m.dates.findIndex((d) => d > issuedDay);
    if (start < 0) continue;
    for (const set of call.sets) {
      const period = call.period + "/" + set.h;
      if (saved.has(period)) continue;
      const row = measure(m, start - 1, set);
      if (row)
        record(db, key, "shadow-grade", period, {
          ...row,
          date: call.date,
          issuedAt: call.issued,
          version: call.version,
          config: call.config,
          conditions: call.conditions
            .filter((x) => x.h === set.h)
            .map((x) => ({ ...x, confirmed: row.actual.includes(x.id) })),
        });
    }
  }
}
export function dashboardShadow(db, m, isPublic) {
  const call = history(db, key, "shadow")[0];
  const path = folder + "report.json";
  const report = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
  if (!call && !report) return;
  const grades = history(db, key, "shadow-grade")
    .filter((g) => g.version === call?.version && g.config === call?.config)
    .reverse();
  const forward = [5, 20, 60].map((h) =>
    summarize(
      grades.filter((x) => x.h === h).map((x) => ({ ...x, i: m.dates.indexOf(x.from) - 1 })),
      h,
    ),
  );
  const data = { report, forward, latest: call?.date, stale: call?.date !== m.date };
  if (!isPublic && call) data.call = call;
  return data;
}
