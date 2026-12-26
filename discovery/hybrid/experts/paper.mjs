import { et } from "../market/prices.mjs";
import { latestRound, recall, remember } from "./db.mjs";
import { lastMark } from "./follow.mjs";

// A separate observation account per arm. Prices here are adjusted closing marks, never fills.
export function riskState(old = {}, p) {
  const m = p.market;
  const fresh = m?.date === et(p.cut).slice(0, 10) && !m.stale;
  const broad = fresh && m.sectors.filter((x) => !x.stale);
  const drop = fresh && m.indices.some((x) => !x.stale && x.change <= -3);
  const hit = drop && broad.length >= 10 && broad.filter((x) => x.change < 0).length >= 0.8 * broad.length;
  const notices = p.risks.filter((x) => x.risk === 2 && p.changes.includes(x.id) && x.source !== "price");
  const out = { ...old, at: p.cut, priceFresh: !!fresh, alerts: notices.length };
  if (hit && (!old.shock || old.shock.slice(0, 10) !== p.cut.slice(0, 10)))
    return { ...out, phase: "제한 관찰", shock: p.cut, stable: 0, resolved: null };
  if (drop || notices.length) {
    out.warning = p.cut;
    if (old.shock && drop) {
      out.stable = 0;
      out.phase = "제한 관찰";
      out.resolved = null;
    }
  }
  if (!old.shock || drop) return out;
  const resolution = p.corrections?.find(
    (x) => x.closed && x.proof?.status === "match" && x.previous && x.previous === old.cause,
  );
  if (resolution && !old.resolved) out.resolved = p.cut;
  return out;
}
export function recover(state, point) {
  if (!state.shock || !point || point.date <= et(state.shock).slice(0, 10) || point.date <= state.last)
    return state;
  const stable =
    point.complete &&
    point.prev === state.last &&
    point.breadth >= state.breadth &&
    point.lowHeld &&
    state.resolved &&
    point.date > et(state.resolved).slice(0, 10)
      ? state.stable + 1
      : 0;
  return {
    ...state,
    last: point.date,
    breadth: point.breadth,
    stable,
    phase: stable >= 2 ? "시험 복귀 검토" : state.resolved ? "안정화 관찰" : "제한 관찰",
  };
}
export function observeRisk(db, p) {
  const prev = JSON.parse(recall(db, "risk") || "{}");
  const risk = riskState(prev, p);
  if (risk.shock === p.cut) {
    const trigger = p.risks.find((x) => x.risk === 2 && x.source === "daily" && x.proof?.status === "match");
    risk.cause = trigger?.title ?? null;
  }
  remember(db, "risk", JSON.stringify(risk));
  if (risk.alerts || risk.phase !== prev.phase) remember(db, `risk/${p.cut}`, JSON.stringify(risk));
  return risk;
}
export function exposure(arm, { valid, confirmed, limited, recovering }) {
  if (!valid || ("CD".includes(arm) && !confirmed)) return 0;
  if ("BD".includes(arm) && limited) return recovering ? 0.25 : 0;
  return 1;
}
export function markPaper(db, now) {
  const r = latestRound(db),
    mark = lastMark(db);
  if (!r || mark?.round !== r.id) return;
  let risk = JSON.parse(recall(db, "risk") || "{}");
  const point = mark.stability;
  risk = recover(risk, point);
  remember(db, "risk", JSON.stringify(risk));
  const old = JSON.parse(recall(db, "paper") || "{}");
  const all = {};
  const watch = r.answer.paths.filter((x) => !["기각", "약화"].includes(x.change));
  const date = mark.quotes.SPY?.date;
  if (
    !date ||
    date < et(r.issued).slice(0, 10) ||
    (date === et(r.issued).slice(0, 10) && et(r.issued).slice(11) >= "16:00")
  )
    return;
  if (date !== et(now).slice(0, 10) || et(now).slice(11) < "16:00") return;
  for (const arm of "ABCD") {
    const prev = old[arm] ?? { value: 100, holdings: {}, day: null };
    if (prev.day && prev.day >= date) {
      all[arm] = prev;
      continue;
    }
    const positions = Object.entries(prev.holdings);
    if (positions.some(([symbol]) => mark.quotes[symbol]?.date !== date)) {
      all[arm] = { ...prev, gap: true };
      continue;
    }
    // Only yesterday's target participates in today's close-to-close move.
    const delta = positions.reduce(
      (sum, [sym, h]) => sum + h.weight * (mark.quotes[sym].close / h.base - 1),
      0,
    );
    const holdings = {};
    for (const x of watch) {
      const confirmed = mark.scores.some(
        (s) => s.kind === "combined" && s.sector === x.sector && ["기존 주도", "진입 유지"].includes(s.lead),
      );
      const weight = exposure(arm, {
        valid: true,
        confirmed,
        limited: !!risk.shock,
        recovering: risk.phase === "시험 복귀 검토" && r.issued > risk.resolved,
      });
      for (const symbol of x.symbols) {
        const q = mark.quotes[symbol];
        if (!weight || !q || q.date !== date || !q.volume) continue;
        holdings[symbol] = {
          base: q.close,
          weight: weight * Math.min(0.05, 1 / Math.max(1, watch.length * x.symbols.length)),
        };
      }
    }
    const value = prev.value * (1 + delta);
    all[arm] = {
      day: date,
      at: now,
      value,
      holdings,
      peak: Math.max(value, prev.peak ?? 100),
      provisional: true,
    };
  }
  remember(db, "paper", JSON.stringify(all));
  remember(db, `marks/${date}`, JSON.stringify(all));
  return all;
}
