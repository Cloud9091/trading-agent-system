import { peers } from "../domain.ts";
import { select } from "../engine.ts";
import { mean } from "../evaluate.ts";
import { board, change, type Tape } from "../market.ts";
import type { Plan } from "./manifest.ts";

type Pick = { day: string; target: string; id: string };
export function first(flags: (boolean | null)[], w: number) {
  for (let i = 0; i < w; i++) {
    if (flags[i] == null) return "pending";
    if (flags[i]) return flags[i + 1] == null ? "pending" : flags[i + 1] ? "hit" : "temporary";
  }
  return "miss";
}
export function measure(p: Plan, tape: Tape, registered?: { subset: Pick[]; expanded: Pick[] }) {
  const days = p.policy.market.days;
  const bar = (i: number) => tape[days[i] ?? ""];
  const daily = days.map((_, i) => board(bar(i - 20), bar(i)));
  const flag = (i: number, t: string) => daily[i]?.find((x) => x.t === t)?.lead ?? null;
  const path = (i: number, t: string) => Array.from({ length: 22 }, (_, k) => flag(i + k + 1, t));
  const relative = (i: number, t: string, n: number) => {
    const a = change(bar(i), bar(i + n), t),
      b = change(bar(i), bar(i + n), "SPY");
    return a == null || b == null ? null : a - b;
  };
  const firstDay = days.findIndex((x) => x >= (p.policy.baseline.start ?? ""));
  if (firstDay < 0) throw Error("no baseline period");
  function summarize(picks: Pick[]) {
    const seen = new Set<string>();
    const unique = picks.filter((x) => {
      const k = x.day + x.target;
      if (seen.has(k) || flag(days.indexOf(x.day), x.target) !== false) return false;
      seen.add(k);
      return true;
    });
    const rows = unique.map((x) => {
      const i = days.indexOf(x.day),
        others = (daily[i] ?? []).filter((t) => !t.lead);
      const own = others.find((y) => y.t === x.target);
      if (!own) throw Error("not scoreable");
      const neighbours = others.filter((t) => t.t !== x.target && Math.abs(t.rank - own.rank) <= 2);
      const momentum = others[unique.filter((a) => a.day === x.day).indexOf(x)];
      const flags = path(i, x.target);
      function comparison(w: number) {
        const hit = (symbol: string) => {
          const r = first(path(i, symbol), w);
          return r === "pending" ? null : Number(r === "hit");
        };
        const result = first(flags, w);
        return {
          result,
          entry: result === "hit" ? days[i + 1 + flags.indexOf(true)] : null,
          random: mean(others.map((t) => hit(t.t))),
          matched: mean(neighbours.map((t) => hit(t.t))),
          momentum: momentum ? hit(momentum.t) : null,
        };
      }
      return {
        ...x,
        rank: own.rank,
        week: comparison(5),
        month: comparison(21),
        excess: Object.fromEntries(p.policy.windows.map((w) => [w, relative(i, x.target, w)])),
      };
    });
    function stat(k: "week" | "month") {
      const mature = rows.filter((x) => x[k].result !== "pending");
      return {
        n: mature.length,
        hits: mature.filter((x) => x[k].result === "hit").length,
        random: mean(mature.map((x) => x[k].random)),
        matched: mean(mature.map((x) => x[k].matched)),
        momentum: mean(mature.map((x) => x[k].momentum)),
      };
    }
    return { count: picks.length, graded: rows.length, rows, week: stat("week"), month: stat("month") };
  }
  const legacy = (which: "subset" | "expanded") =>
    registered?.[which] ??
    select(p.controls[which], tape)
      .routes.filter((x) => x.status === "watch")
      .map((r) => ({ day: r.day, target: r.rule.target, id: r.cycle }));
  const early = p.research.cards.filter((c) => c.state === "watch");
  const pick = (tier: string) =>
    early.flatMap((c) =>
      c.basket && c.proxyUse === tier ? [{ day: c.day, target: c.basket, id: c.id }] : [],
    );
  const primary = summarize(pick("primary"));
  const diagnostic = summarize(pick("diagnostic"));
  const legacyExpanded = summarize(legacy("expanded"));
  function matchedDates(left: Pick[], right: Pick[]) {
    const align = (a: Pick[], b: Pick[]) =>
      a.filter(
        (x, i) =>
          a.slice(0, i).filter((y) => y.day === x.day).length < b.filter((y) => y.day === x.day).length,
      );
    return { ai: summarize(align(left, right)), rules: summarize(align(right, left)) };
  }
  const dailyLog = days.slice(firstDay).map((day) => {
    const items = p.research.cards.filter((c) => c.day === day);
    return {
      day,
      total: items.length,
      selected: items.filter((c) => c.state === "watch").length,
      held: items.filter((c) => c.state === "hold").length,
    };
  });
  const missed = [];
  for (let i = firstDay + 1; i < days.length - 1; i++)
    for (const t of peers) {
      if (flag(i - 1, t) !== false || !flag(i, t) || !flag(i + 1, t)) continue;
      const prior = p.research.cards.filter(
        (c) => c.basket === t && i - days.indexOf(c.day) > 0 && i - days.indexOf(c.day) <= 21,
      );
      const why = primary.rows.some((r) => r.target === t && r.month.entry === days[i])
        ? "captured"
        : !prior.length
          ? "no mapped route"
          : prior.every((c) => c.state !== "watch")
            ? "held"
            : prior.every((c) => c.proxyUse !== "primary")
              ? "weak proxy"
              : "timing";
      const captured5 = primary.rows.some((r) => r.target === t && r.week.entry === days[i]);
      missed.push({ day: days[i], target: t, why, captured5 });
    }
  return {
    primary,
    diagnostic,
    legacySubset: summarize(legacy("subset")),
    legacyExpanded,
    dailyLog,
    paired: matchedDates(primary.rows, legacyExpanded.rows),
    missed,
  };
}
