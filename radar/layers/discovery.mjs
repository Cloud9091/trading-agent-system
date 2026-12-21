import { metrics, rank } from "./rotation.mjs";
export default {
  requires: ["rotation"],
  provides: "ideas",
  async run({
    market,
    universe,
    inputs: {
      rotation: { rows },
    },
    options,
  }) {
    const companies = new Map();
    for (const r of rows) {
      for (const symbol of universe.find((x) => x.id === r.id).members) {
        const x = metrics(market, symbol);
        if (!x) continue;
        const item = companies.get(symbol) ?? { ...x, links: [], strength: 0 };
        item.links.push(r.id);
        item.strength = Math.max(item.strength, r.score);
        companies.set(symbol, item);
      }
    }
    const stocks = rank([...companies.values()], options.weights).slice(0, options.count);
    if (stocks.length < options.count) throw Error("후보 데이터 부족");
    const sectors = rows.filter((x) => x.group === "sector");
    const themes = rows.filter((x) => x.group === "theme");
    const top = (a) => a.slice(0, 3).map((x) => x.id);
    return {
      stocks,
      sector: top(sectors),
      theme: top(themes),
      baseline: top([...sectors].sort((a, b) => b.rs - a.rs)),
      universe: rows.map((x) => [x.id, x.group]),
      coverage: companies.size,
    };
  },
};
