import { indices, series } from "./tape.mjs";
export const mean = (a) => (a.length ? a.reduce((a, b) => a + b, 0) / a.length : null);
export const change = (a, n) => (a.length > n ? a.at(-1) / a.at(-n - 1) - 1 : null);
const ma = (a, n) => mean(a.slice(-n));
// Same close-based regime calculation as the historical Watch. No exposure or trading output.
export function regime(db, day) {
  const data = Object.fromEntries(
    indices.map((s) => [s, new Map(series(db, s, day).map((b) => [b.day, b.close]))]),
  );
  const dates = [...data.SPY.keys()],
    tail = dates.slice(-121);
  const missing = indices.filter((s) => !data[s].has(day) || tail.some((d) => !data[s].has(d)));
  if (missing.length || tail.length < 121)
    return { state: "unknown", day, missing, last: dates.at(-1), flags: ["지수 자료 부족"] };
  const h = Object.fromEntries(indices.map((s) => [s, []])),
    warm = [];
  let stable = 0,
    streak = 0,
    defend = false,
    risk = false,
    wasDefense = false,
    result;
  for (const date of dates) {
    if (indices.some((s) => !data[s].has(date))) continue;
    for (const s of indices) h[s].push(data[s].get(date));
    const p = h.SPY,
      q = h.QQQ,
      last = p.at(-1);
    if (p.length < 121) continue;
    const width = (n) => ["RSP", "QQQ", "IWM"].filter((s) => h[s].at(-1) > ma(h[s], n)).length;
    const w = width(50),
      breadth = width(20),
      p50 = ma(p, 50),
      p100 = ma(p, 100),
      p20 = ma(p, 20);
    const bull = last > p100 && p50 > mean(p.slice(-70, -20)) && w >= 2;
    const high = last / Math.max(...p.slice(-63)) - 1,
      hot = last / p50 >= 1.04 || q.at(-1) / ma(q, 50) >= 1.06;
    warm.push(hot);
    const hollow =
      high > -0.03 &&
      (breadth <= 1 ||
        (change(h.RSP, 21) - change(p, 21) < -0.025 && change(h.IWM, 21) - change(p, 21) < -0.03));
    const v = h.VIX.at(-1),
      vol = v >= 25 || (v > h.VIX3M.at(-1) && v >= 18);
    const credit = change(h.HYG, 10) - change(h.IEF, 10) <= -0.015,
      bonds = change(h.TLT, 10) < -0.035,
      roll = change(p, 5) <= -0.02 || change(q, 5) <= -0.035;
    const cracks = [breadth <= 1, vol, credit, bonds, roll, last < p20].filter(Boolean).length;
    const warn =
      (warm.slice(-10).some(Boolean) && (hollow || cracks >= 2)) ||
      (hollow && cracks >= 2) ||
      (last < p50 && w <= 1) ||
      (vol && cracks >= 2) ||
      cracks >= 3;
    const shock =
      (last < p50 && w <= 1 && (vol || credit || high <= -0.05)) ||
      (change(p, 1) <= -0.03 && breadth <= 1) ||
      (last < p100 && high <= -0.08);
    streak = last > p20 && breadth >= 2 && !vol && !credit ? streak + 1 : 0;
    stable = bull && !warn && last > p50 && breadth >= 2 ? stable + 1 : 0;
    if (shock) defend = risk = wasDefense = true;
    else if (defend && streak >= 3) defend = false;
    if (warn) risk = true;
    if (stable >= 3) risk = wasDefense = false;
    const state = defend
      ? "defense"
      : warn
        ? "fragile"
        : risk && wasDefense
          ? "recover"
          : bull
            ? hot
              ? "heat"
              : "bull"
            : "mixed";
    result = {
      state,
      day: date,
      width: w,
      breadth,
      vix: v,
      high,
      gap: last / p50 - 1,
      streak,
      hot,
      shock,
      flags: [
        hot && "과열권",
        hollow && "상승 참여 약화",
        vol && "변동성 압력",
        credit && "회사채 상대 약세",
        bonds && "장기채 하락",
        roll && "단기 급락",
        defend && !shock && "안정 조건 확인 중",
      ].filter(Boolean),
    };
  }
  return result;
}
export function technical(db, symbol, day) {
  const a = series(db, symbol, day);
  if (!a.length || a.at(-1).day !== day) return null;
  const p = a.map((x) => x.close),
    v = a.map((x) => x.turnover);
  return {
    d5: change(p, 5),
    d21: change(p, 21),
    d63: change(p, 63),
    volume:
      v.length >= 25 && v.slice(-25).every((x) => x > 0) ? mean(v.slice(-5)) / mean(v.slice(-25, -5)) : null,
  };
}
export function trackIncidents(previous, changes, db, day) {
  const all = new Map(previous.map((x) => [x.key, x]));
  for (const c of changes) {
    const old = all.get(c.key);
    if (!c.key || !c.reasons.length) continue;
    if (old && old.scope !== c.scope) continue;
    const cleared = ["easing", "resolved"].includes(c.state);
    const state =
      cleared && (!c.checked || !c.evidence.trim() || !c.reasons.some((k) => k.startsWith("N")) || !old)
        ? old?.state || "unknown"
        : c.state;
    all.set(c.key, { ...c, state, first: old?.first || day, asOf: day, prior: old?.state });
  }
  return [...all.values()].map((x) => {
    const symbol = x.scope === "market" ? "SPY" : x.symbols[0];
    const pct = symbol ? technical(db, symbol, day)?.d5 : null;
    return {
      ...x,
      price: pct == null ? "미확인" : pct > 0.02 ? "5일 반등" : pct < -0.02 ? "5일 약세" : "5일 보합",
      pct,
    };
  });
}
