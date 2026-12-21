import { metrics } from "./rotation.mjs";

// Compare identical, overlapping 20-session windows ending five sessions apart.
export function detect(rows, before, thresholds) {
  const pairs = rows.flatMap(({ id, name, group, phase, rs }) => {
    const prior = before.get(id);
    if (!prior) return [];
    const delta = rs - prior.rs;
    const crossed = rs > 0 !== prior.rs > 0;
    const leadership = (phase === "주도") !== (prior.phase === "주도");
    const event = (crossed || leadership) && Math.abs(delta) >= thresholds[group];
    return [{ id, name, group, phase, prevPhase: prior.phase, rs, prev: prior.rs, delta, event }];
  });
  const sectors = pairs.filter((x) => x.group === "sector").sort((a, b) => b.rs - a.rs);
  const events = pairs.filter((x) => x.event).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const top = sectors[0];
  const strongest = events.find((x) => x.delta > 0);
  const weakest = events.find((x) => x.delta < 0);
  const evidence = [...new Set([top, strongest, weakest, ...events].filter(Boolean))].slice(0, 3);
  return {
    evidence,
    events,
    total: sectors.length,
    above: sectors.filter((x) => x.rs > 0).length,
    wasAbove: sectors.filter((x) => x.prev > 0).length,
  };
}
export default {
  provides: "changes",
  requires: ["rotation"],
  run({ market, inputs, options }) {
    const { rows, date } = inputs.rotation;
    const start = market.dates.length - 6;
    const before = new Map(rows.map(({ id }) => [id, metrics(market, id, start)]));
    return { thresholds: options, date, from: market.dates[start], ...detect(rows, before, options) };
  },
};
