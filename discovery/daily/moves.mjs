// What moved apart from the market. Code only: it names no theme and explains nothing.
// Every number uses sessions up to the last closed one, so nothing later than the cut can enter.
const span = 140; // sessions needed: 120 to learn who moves together, then the last 10 and the 10 before
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sum = (xs) => xs.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);

// One company's move with its usual share of the market's move taken out.
function measure(bars, days, market) {
  if (bars.at(-1)?.day !== days.at(-1)) return null;
  const at = new Map(bars.map((b) => [b.day, b]));
  const row = days.map((d) => at.get(d));
  const back = row.map((b, i) => (i && b && row[i - 1] ? Math.log(b.close / row[i - 1].close) : Number.NaN));
  const known = back.flatMap((y, i) => (i && i <= span - 10 && Number.isFinite(y) ? [[market[i], y]] : []));
  if (known.length < 110) return null;
  const mx = mean(known.map(([x]) => x)),
    my = mean(known.map(([, y]) => y));
  const slope = sum(known.map(([x, y]) => (x - mx) * (y - my))) / sum(known.map(([x]) => (x - mx) ** 2));
  const beta = Math.max(-0.5, Math.min(3, slope));
  const own = back.map((y, i) => y - beta * market[i]);
  const calm = own.slice(-65, -5).filter(Number.isFinite);
  const m = mean(calm);
  const usual = Math.sqrt(mean(calm.map((x) => (x - m) ** 2)));
  if (!(usual > 0.004)) return null;
  return {
    own,
    z5: sum(own.slice(-5)) / (usual * Math.sqrt(5)),
    z10: sum(own.slice(-10)) / (usual * Math.sqrt(10)),
    before: sum(own.slice(-20, -10)) / (usual * Math.sqrt(10)),
  };
}
// Ten companies that moved most alike in the 120 sessions before the recent ten.
function alike(list) {
  const unit = list.map(([, f]) => {
    const v = Float32Array.from(f.own.slice(-130, -10), (x) =>
      Number.isFinite(x) ? Math.max(-0.15, Math.min(0.15, x)) : 0,
    );
    const m = mean([...v]);
    const size = Math.sqrt(sum([...v].map((x) => (x - m) ** 2))) || 1;
    return v.map((x) => (x - m) / size);
  });
  const near = unit.map(() => []);
  for (let i = 0; i < unit.length; i++)
    for (let j = i + 1; j < unit.length; j++) {
      let c = 0;
      for (let k = 0; k < 120; k++) c += unit[i][k] * unit[j][k];
      if (c > 0.3 && c < 0.97) {
        near[i].push([c, j]);
        near[j].push([c, i]);
      }
    }
  return near.map((x) =>
    x
      .sort((a, b) => b[0] - a[0])
      .slice(0, 10)
      .map(([, j]) => j),
  );
}
export function moves(series, spy) {
  const days = spy.slice(-span - 1).map((b) => b.day);
  if (days.length <= span) throw Error("market history missing");
  const line = spy.slice(-span - 1);
  const market = line.map((b, i) => (i ? Math.log(b.close / line[i - 1].close) : 0));
  const list = Object.entries(series)
    .map(([s, bars]) => [s, measure(bars, days, market)])
    .filter(([, f]) => f);
  if (!list.length) throw Error("no company history");
  const near = alike(list);
  const up = (k) => (j) => list[j][1][k] > 0.5;
  const rising = new Set(
    near.flatMap((peers, i) =>
      peers.length >= 6 &&
      peers.filter(up("z10")).length / peers.length >= 0.6 &&
      peers.filter(up("before")).length / peers.length <= 0.3
        ? [i]
        : [],
    ),
  );
  const groups = [],
    seen = new Set();
  for (const first of rising) {
    if (seen.has(first)) continue;
    const group = [],
      queue = [first];
    seen.add(first);
    while (queue.length) {
      const i = queue.pop();
      group.push(i);
      for (const j of near[i])
        if (rising.has(j) && !seen.has(j) && near[j].includes(i)) {
          seen.add(j);
          queue.push(j);
        }
    }
    if (group.length >= 3)
      groups.push(group.sort((a, b) => list[b][1].z10 - list[a][1].z10).map((i) => list[i][0]));
  }
  groups.sort((a, b) => b.length - a.length);
  const grouped = new Set(groups.flat());
  const loud = list
    .filter(([s, f]) => !grouped.has(s) && Math.abs(f.z5) >= 2)
    .sort((a, b) => Math.abs(b[1].z5) - Math.abs(a[1].z5))
    .map(([s]) => s);
  return { day: days.at(-1), measured: list.length, groups, loud, by: new Map(list) };
}
// Expected profit went up while the price went down.
export const apart = (trend, change) =>
  Object.entries(trend)
    .filter(([, e]) => e.before >= 0.1 && e.now / e.before >= 1.1)
    .map(([s, e]) => ({ symbol: s, epsUpPct: Math.round(100 * (e.now / e.before - 1)), d63: change[s] }))
    .filter((x) => x.d63 <= -10)
    .sort((a, b) => b.epsUpPct - b.d63 - (a.epsUpPct - a.d63))
    .slice(0, 10);
