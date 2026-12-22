import { rank } from "./rotation.mjs";
export const horizons = [5, 20, 60];
export const top = (rows, key) =>
  [...rows]
    .sort((a, b) => b[key] - a[key] || a.id.localeCompare(b.id))
    .slice(0, 3)
    .map((r) => r.id);
export function scoreGroup(group, weights) {
  const rows = group.map(({ id, name, group, rs, short, long, acc, breadth, phase, count }) => ({
    id,
    name,
    group,
    rs,
    short,
    long,
    acc,
    breadth,
    phase,
    count,
    reversal: short - (rs - short) / 3,
    room: -Math.abs(rs),
    expansion: acc,
    trend: Math.min(rs, long / 3),
  }));
  const component = (label, w) => {
    for (const item of rank(rows, w)) item[label] = Math.round(item.score * 10) / 10;
  };
  component("leadership", { rs: 55, long: 30, breadth: 15 });
  component("emergence", { expansion: 40, reversal: 25, short: 20, breadth: 15 });
  component("opportunity", { room: 30, trend: 25, emergence: 30, breadth: 15 });
  for (const h of horizons) {
    const [leadership, emergence, opportunity] = weights[h];
    component(h, { leadership, emergence, opportunity });
  }
  return rows;
}
export default {
  provides: "forecast",
  requires: ["rotation", "ideas"],
  run({ inputs: { rotation, ideas }, options }) {
    const rows = ["sector", "theme"].flatMap((g) =>
      scoreGroup(
        rotation.rows.filter((r) => r.group === g),
        options.weights,
      ),
    );
    const sectors = rows.filter((r) => r.group === "sector"),
      themes = rows.filter((r) => r.group === "theme");
    return {
      date: rotation.date,
      rows,
      baseline: top(sectors, "rs"),
      opportunity: top(sectors, "opportunity"),
      stocks: ideas.stocks.map((x) => x.id),
      quant: horizons.map((h) => ({ h, sector: top(sectors, h), theme: top(themes, h) })),
    };
  },
};
