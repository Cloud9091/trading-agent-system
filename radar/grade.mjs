import { ny } from "./prices.mjs";
import { history, record } from "./store.mjs";
// Use the first close strictly after publication (New York date), then hold for h sessions.
export function grade(m, call, h) {
  const issuedDay = ny(new Date(call.issued));
  const start = m.dates.findIndex((d) => d > issuedDay);
  const from = m.dates[start],
    to = m.dates[start + h];
  if (start < 0 || !to) return;
  function gain(id) {
    const p = m.prices[id];
    return p?.[from] && p[to] ? 100 * (p[to] / p[from] - 1) : null;
  }
  const spy = gain("SPY");
  if (spy === null) return;
  const baskets = {
    quant: call.quant,
    quantTheme: call.quantTheme,
    opportunity: call.opportunity,
    sector: call.sector,
    baseline: call.baseline,
    theme: call.theme,
    stocks: call.stocks?.map((x) => x.id),
  };
  const scores = {};
  for (const [key, ids] of Object.entries(baskets)) {
    if (!ids?.length) continue;
    const members = ids.map((id) => ({ id, gain: gain(id) }));
    const group = ["baseline", "quant", "opportunity"].includes(key)
      ? "sector"
      : key === "quantTheme"
        ? "theme"
        : key;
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
// Incomplete results remain provisional. Preserve old rows even when repairing a legacy null grade.
export function settled(score) {
  return (
    !!score &&
    !score.provisional &&
    Number.isFinite(score.spy) &&
    Object.entries(score.scores).every(
      ([k, x]) => Number.isFinite(x.excess) && (k === "stocks" || Number.isInteger(x.hits)),
    )
  );
}
export function resolveGrade(db, profile, layer, period, past, m, call, h) {
  if (settled(past)) return past;
  const score = grade(m, call, h);
  if (score && score.to === m.provisional) score.provisional = true;
  if (settled(score)) record(db, profile, past ? "repair-" + layer : "grade-" + layer, period, score);
  return score;
}
export function savedGrades(db, profile, layer) {
  return new Map(
    ["grade-", "repair-"].flatMap((prefix) => history(db, profile, prefix + layer).map((x) => [x.period, x])),
  );
}
export function evaluate(db, profile, m, horizons) {
  const result = [];
  for (const layer of ["weekly", "daily", "ai"]) {
    const past = savedGrades(db, profile, layer);
    for (const call of history(db, profile, layer)) {
      if (!call.sector.length) continue;
      for (const h of horizons) {
        const period = `${call.period}/${h}`;
        const score = resolveGrade(db, profile, layer, period, past.get(period), m, call, h);
        result.push({
          layer,
          period: call.period,
          h,
          issued: call.issued,
          ids: call.sector,
          pending: !!score && !settled(score),
          ...(score ? { from: score.from, to: score.to, spy: score.spy, scores: score.scores } : {}),
        });
      }
    }
  }
  return result;
}

// An issued cohort supplies one common timestamp and universe for every strategy.
export function reviewV2(db, id, m, calls) {
  const past = savedGrades(db, id, "v2");
  return calls.flatMap((call) => {
    const issuedDay = ny(new Date(call.issued));
    return call.quant.map((q) => {
      const h = q.h,
        a = call.ai?.find((x) => x.h === h);
      const compare = {
        ...call,
        sector: a?.sector,
        theme: a ? [a.theme] : undefined,
        stocks: a ? [{ id: a.stock }] : undefined,
        quant: q.sector,
        quantTheme: q.theme,
      };
      const period = call.period + "/" + h;
      const score = resolveGrade(db, id, "v2", period, past.get(period), m, compare, h);
      return {
        date: call.date,
        issued: call.issued,
        h,
        from: score?.from ?? m.dates.find((d) => d > issuedDay),
        to: score?.to,
        status: !score ? "대기" : settled(score) ? "확정" : "시세 대기",
        scores: score?.scores,
      };
    });
  });
}
