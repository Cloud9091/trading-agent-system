import { ny } from "./prices.mjs";
import { history, record } from "./store.mjs";
// Use the first close strictly after publication (New York date), then hold for h sessions.
export function grade(m, call, h) {
  const start = m.dates.findIndex((d) => d > ny(new Date(call.issued)));
  const from = m.dates[start],
    to = m.dates[start + h];
  if (start < 0 || !to) return;
  function gain(id) {
    const p = m.prices[id];
    return p?.[from] && p[to] ? 100 * (p[to] / p[from] - 1) : null;
  }
  const spy = gain("SPY");
  const baskets = {
    sector: call.sector,
    baseline: call.baseline,
    theme: call.theme,
    stocks: call.stocks?.map((x) => x.id),
  };
  const scores = {};
  for (const [key, ids] of Object.entries(baskets)) {
    if (!ids?.length) continue;
    const members = ids.map((id) => ({ id, gain: gain(id) }));
    const group = key === "baseline" ? "sector" : key;
    const peers = call.universe.filter((x) => x[1] === group).map(([id]) => ({ id, gain: gain(id) }));
    const winners =
      peers.length && peers.every((x) => x.gain !== null)
        ? peers
            .sort((a, b) => b.gain - a.gain)
            .slice(0, 3)
            .map((x) => x.id)
        : null;
    scores[key] = {
      members,
      excess: members.some((x) => x.gain === null)
        ? null
        : members.reduce((s, x) => s + x.gain, 0) / ids.length - spy,
      hits: winners ? ids.filter((id) => winners.includes(id)).length : null,
    };
  }
  return { from, to, h, spy, scores };
}
export function evaluate(db, profile, m, horizons) {
  const result = [];
  for (const layer of ["weekly", "daily", "ai"]) {
    const past = new Map(history(db, profile, `grade-${layer}`).map((x) => [x.period, x]));
    for (const call of history(db, profile, layer)) {
      if (!call.sector.length) continue;
      for (const h of horizons) {
        const period = `${call.period}/${h}`;
        const score = past.get(period) ?? grade(m, call, h);
        if (score && !past.has(period)) record(db, profile, `grade-${layer}`, period, score);
        result.push({
          layer,
          period: call.period,
          h,
          issued: call.issued,
          ids: call.sector,
          ...(score ? { from: score.from, to: score.to, spy: score.spy, scores: score.scores } : {}),
        });
      }
    }
  }
  return result;
}
