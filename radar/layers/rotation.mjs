const sort = (a, b) => b.score - a.score || a.id.localeCompare(b.id);
export function metrics(m, id, end = m.dates.length - 1) {
  const p = m.prices[id],
    day = (i) => m.dates[end - i],
    price = (i) => p?.[day(i)];
  if (![0, 5, 20, 40, 63, 126].every((i) => price(i) > 0)) return null;
  const ret = (n, k = 0) => 100 * (price(k) / price(n) - 1);
  const rel = (n, k = 0) => ret(n, k) - 100 * (m.prices.SPY[day(k)] / m.prices.SPY[day(n)] - 1);
  const rs = rel(20),
    acc = rs - rel(40, 20);
  return {
    id,
    r5: ret(5),
    r20: ret(20),
    r63: ret(63),
    r126: ret(126),
    rs,
    acc,
    short: rel(5),
    long: rel(63),
    phase: rs > 0 ? (acc > 0 ? "주도" : "둔화") : acc > 0 ? "회복" : "소외",
  };
}
export function rank(rows, weights) {
  if (!rows.length) return [];
  const sum = Object.values(weights).reduce((a, b) => a + b, 0);
  if (!sum || Object.values(weights).some((x) => !Number.isFinite(x) || x < 0))
    throw Error("invalid weights");
  for (const row of rows) {
    row.score = 0;
    for (const [key, w] of Object.entries(weights)) {
      if (!Number.isFinite(row[key])) throw Error(`unknown factor ${key}`);
      const lower = rows.filter((x) => x[key] < row[key]).length;
      const tied = rows.filter((x) => x[key] === row[key]).length;
      row.score += (100 * w * (lower + (tied - 1) / 2)) / Math.max(1, rows.length - 1) / sum;
    }
  }
  return rows.sort(sort);
}
export function scan(m, universe, weights, end = m.dates.length - 1) {
  const rows = universe.flatMap(({ id, name, group, members }) => {
    const x = metrics(m, id, end);
    if (!x) return [];
    const sample = members.map((s) => metrics(m, s, end)).filter(Boolean);
    const breadth = sample.length ? (100 * sample.filter((y) => y.rs > 0).length) / sample.length : 50;
    return [{ ...x, name, group, breadth, count: sample.length }];
  });
  return ["sector", "theme"].flatMap((g) =>
    rank(
      rows.filter((x) => x.group === g),
      weights,
    ),
  );
}
export default {
  provides: "rotation",
  async run({ market: m, universe, options: { weights } }) {
    const rows = scan(m, universe, weights);
    const prior = scan(m, universe, weights, m.dates.length - 6);
    for (const row of rows) {
      const prev = prior.find((x) => x.id === row.id);
      row.delta = prev ? row.score - prev.score : null;
      const d = m.dates.slice(-253);
      row.path = d.map((day) => m.prices[row.id][day] / m.prices.SPY[day] || null);
    }
    if (rows.filter((x) => x.group === "sector").length !== 11) throw Error("11개 섹터 데이터 필요");
    return {
      date: m.date,
      rows,
      missing: universe.filter((x) => !rows.some((y) => x.id === y.id)).map((x) => x.id),
    };
  },
};
