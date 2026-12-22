import { sectors } from "./collect.mjs";
export const methods = ["A", "B", "C", "D", "E", "P", "F"];
const sum = (a) => a.reduce((s, x) => s + x, 0);
const mean = (a) => (a.length ? sum(a) / a.length : null);
const ratio = (a, b) => (b ? a / b : null);
export function measure(m, i, set) {
  const from = m.dates[i + 1],
    to = m.dates[i + 1 + set.h];
  if (!from || !to || to === m.provisional) return;
  const gains = {};
  for (const id of ["SPY", ...sectors.map((x) => x.id)]) {
    const p = m.prices[id];
    if (!(p?.[from] > 0 && p[to] > 0)) return;
    gains[id] = 100 * (p[to] / p[from] - 1);
  }
  const peers = sectors.map((x) => x.id).sort((a, b) => gains[b] - gains[a]);
  const real = peers.slice(0, 3);
  const result = {
    i,
    date: m.dates[i],
    from,
    to,
    h: set.h,
    actual: real,
    novel: real.filter((id) => !set.A.includes(id)).length,
    equal: mean(peers.map((x) => gains[x])) - gains.SPY,
  };
  for (const k of methods) {
    const ids = set[k],
      newIds = ids.filter((x) => !set.A.includes(x));
    result[k] = {
      ids,
      excess: mean(ids.map((x) => gains[x])) - gains.SPY,
      hits: ids.filter((x) => real.includes(x)).length,
      added: newIds.length,
      caught: newIds.filter((x) => real.includes(x)).length,
    };
  }
  return result;
}
function lowerBound(xs, h) {
  let seed = 3421;
  const reps = Array.from({ length: 1500 }, () => {
    let total = 0;
    for (let j = 0; j < xs.length; j += h) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const start = Math.floor((seed / 2 ** 32) * (xs.length - h + 1));
      for (let k = 0; k < Math.min(h, xs.length - j); k++) total += xs[start + k];
    }
    return total / xs.length;
  });
  return reps.sort((a, b) => a - b)[Math.floor(0.025 * reps.length)];
}
export function summarize(rows, h) {
  const out = {
    h,
    n: rows.length,
    first: rows[0]?.date,
    last: rows.at(-1)?.date,
    equal: mean(rows.map((r) => r.equal)),
  };
  if (!rows.length) return { ...out, pass: false };
  let next = -1;
  const independent = rows.filter((r) => {
    if (r.i < next) return false;
    next = r.i + h;
    return true;
  });
  out.blocks = independent.length;
  for (const k of methods) {
    const sumField = (f) => sum(rows.map((r) => r[k][f]));
    const excess = sumField("excess") / rows.length;
    out[k] = {
      excess,
      net: excess - 0.1,
      hits: sumField("hits") / rows.length,
      precision: ratio(sumField("caught"), sumField("added")),
      recall: ratio(sumField("caught"), sum(rows.map((r) => r.novel))),
      independent: mean(independent.map((r) => r[k].excess)),
    };
  }
  out.bounds = Object.fromEntries(
    ["A", "B"].map((k) => [
      k,
      rows.length < h
        ? null
        : lowerBound(
            rows.map((r) => r.F.excess - r[k].excess),
            h,
          ),
    ]),
  );
  out.tests = {
    sample: rows.length >= 100 && out.blocks >= 10,
    discovery: ["precision", "recall"].every((k) => Number.isFinite(out.B[k]) && out.F[k] > out.B[k]),
    ...Object.fromEntries(
      ["excess", "hits", "independent"].map((k) => [k, out.F[k] > Math.max(out.A[k], out.B[k])]),
    ),
    confidence: out.bounds.A > 0 && out.bounds.B > 0,
  };
  out.pass = Object.values(out.tests).every(Boolean);
  return out;
}
