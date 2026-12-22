import { readFileSync } from "node:fs";
import { horizons, scoreGroup, top } from "../layers/forecast.mjs";
import { metrics, rank, scan } from "../layers/rotation.mjs";
import { sectors } from "./collect.mjs";

const cfg = JSON.parse(readFileSync(new URL("baseline.json", import.meta.url)));
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const macro = ["shortRate", "curve", "real", "dollar", "oil", "copper", "credit"];
const sentiment = ["volatility", "participation"];
const factors = [...macro, ...sentiment];
export function drivers(m, i) {
  const d = m.dates[i];
  const price = (id) => m.prices[id]?.[d];
  const log = (id) => Math.log(price(id));
  // Government and volatility closes get a one-session publication buffer.
  function lag(id) {
    for (let k = 1; k <= 3; k++) {
      const value = m.prices[id]?.[m.dates[i - k]];
      if (Number.isFinite(value)) return value;
    }
    return NaN;
  }
  return {
    shortRate: lag("BC_2YEAR"),
    curve: lag("BC_10YEAR") - lag("BC_2YEAR"),
    real: lag("TC_10YEAR"),
    dollar: log("UUP"),
    oil: log("USO"),
    copper: log("CPER"),
    credit: log("HYG") - log("IEF"),
    volatility: Math.log(lag("VIX")),
    participation: log("RSP") - log("SPY"),
  };
}
function standardize(a) {
  const mu = mean(a),
    sd = Math.sqrt(mean(a.map((x) => (x - mu) ** 2)));
  if (!(sd > 0)) return;
  return a.map((x) => (x - mu) / sd);
}
const changes = (a) => a.slice(1).map((v, i) => v - a[i]);
function exposure(m, i, rows) {
  const path = Array.from({ length: 127 }, (_, k) => drivers(m, i - 126 + k));
  const series = {},
    signals = {},
    missing = [];
  for (const key of factors) {
    const deltas = changes(path.map((x) => x[key]));
    const z = standardize(deltas);
    if (!z) {
      missing.push(key);
      continue;
    }
    series[key] = z;
    signals[key] = Math.tanh(mean(z.slice(-20)) * Math.sqrt(20));
  }
  if (missing.length) return { missing };
  for (const row of rows) {
    const y = standardize(
      changes(
        path.map((_, k) => {
          const d = m.dates[i - 126 + k];
          return Math.log(m.prices[row.id][d] / m.prices.SPY[d]);
        }),
      ),
    );
    if (!y) return { missing: [row.id] };
    const impact = (key) => mean(series[key].map((v, j) => v * y[j])) * signals[key];
    row.macro = mean(macro.map(impact));
    row.sentiment = mean(sentiment.map(impact));
  }
  const risk = mean([signals.credit, -signals.volatility, signals.participation]);
  return {
    missing,
    signals,
    risk: risk > 0.2 ? "위험 선호" : risk < -0.2 ? "위험 회피" : "혼조",
    rates: signals.real > 0.3 ? "실질금리 상승" : signals.real < -0.3 ? "실질금리 하락" : "실질금리 혼조",
    conflict: signals.volatility * signals.participation > 0,
  };
}
function component(rows, key, weights) {
  for (const r of rank([...rows], weights)) r[key] = r.score;
}
export function evaluateDay(m, i) {
  const raw = scan(m, sectors, cfg.layers[0].options.weights, i);
  if (raw.length !== 11) return;
  const rows = scoreGroup(raw, cfg.layers[3].options.weights);
  const state = exposure(m, i, rows);
  if (state.missing.length) return { state };
  for (const r of rows) {
    const rel = (k) => {
      const d = m.dates[i - k];
      return Math.log(m.prices[r.id][d] / m.prices.SPY[d]);
    };
    r.bounce = rel(5) - rel(0);
    r.medium = rel(5) - rel(63);
    r.slow = rel(20) - rel(126);
    r.trend126 = rel(0) - rel(126);
  }
  component(rows, "fast", { bounce: 55, medium: 30, breadth: 15 });
  component(rows, "swing", { medium: 50, rs: 35, breadth: 15 });
  component(rows, "slowTrend", { slow: 60, trend126: 25, breadth: 15 });
  component(rows, "M", { macro: 1 });
  component(rows, "S", { sentiment: 1 });
  const sets = horizons.map((h, k) => {
    const p = ["fast", "swing", "slowTrend"][k];
    const pick = (base, ma, sa) =>
      top(
        rows.map((r) => ({ id: r.id, value: r[base] + ma * r.M + sa * r.S })),
        "value",
      );
    return {
      h,
      A: top(rows, "rs"),
      B: top(rows, h),
      C: pick(h, 0.25, 0),
      D: pick(h, 0, 0.25),
      E: pick(h, 0.25, 0.25),
      P: top(rows, p),
      F: pick(p, 0.25, 0.25),
    };
  });
  return {
    date: m.dates[i],
    state,
    sets,
    rows: rows.map(({ id, count, macro, sentiment, breadth }) => ({ id, count, macro, sentiment, breadth })),
  };
}
export function candidates(m, i, day, ideas) {
  const reasons = new Map();
  const add = (id, reason) => reasons.set(id, [...(reasons.get(id) ?? []), reason]);
  for (const stock of ideas.stocks) add(stock.id, "v2");
  const members = new Set(sectors.flatMap((r) => r.members));
  const list = Array.from(members, (id) => metrics(m, id, i)).filter(Boolean);
  for (const s of top(list, "acc")) add(s, "가속");
  for (const s of top(
    list.filter((x) => x.rs < 0),
    "short",
  ))
    add(s, "단기 반전 관찰");
  for (const sector of top(day.rows, "macro")) {
    const pool = list.filter((x) => sectors.find((y) => y.id === sector).members.includes(x.id));
    if (pool.length) add(top(pool, "rs")[0], "거시 민감도");
  }
  return [...reasons].map(([id, why]) => ({ id, why }));
}
