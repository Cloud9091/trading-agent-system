// Excess return in percentage points, not the percentage change of an ETF/SPY ratio.
export function leadership(m, rows) {
  const end = m.dates.length - 1;
  const marks = Array.from({ length: 10 }, (_, i) => end - 5 * (9 - i));
  const relative = (id, t, n) => {
    const first = m.dates[t - n],
      last = m.dates[t];
    const p = m.prices[id],
      spy = m.prices.SPY;
    if (![p?.[first], p?.[last], spy[first], spy[last]].every((x) => x > 0)) return null;
    return +(100 * (p[last] / p[first] - spy[last] / spy[first])).toFixed(4);
  };
  return {
    dates: marks.map((t) => m.dates[t]),
    values: Object.fromEntries(
      rows.map(({ id }) => [
        id,
        Object.fromEntries([5, 20, 63].map((n) => [n, marks.map((t) => relative(id, t, n))])),
      ]),
    ),
  };
}
