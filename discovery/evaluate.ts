import { firstLead } from "../specs/investing/policy.ts";
import { hash, peers } from "./domain.ts";
import type { Research, Route } from "./engine.ts";
import { board, change, type Tape } from "./market.ts";
export const mean = (v: (number | null)[]) => {
  const known = v.filter((x): x is number => x !== null);
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
};
export function evaluate(research: Research, tape: Tape, windows: number[]) {
  const days = Object.keys(tape).sort();
  const price = (i: number) => tape[days[i] ?? ""];
  const boards = days.map((_, i) => board(price(i - 20), price(i)));
  const lead = (i: number, id: string) => boards[i]?.find((r) => r.t === id)?.lead;
  function result(i: number, target: string) {
    const path: boolean[] = [];
    for (let offset = 1; offset <= 6; offset++) {
      const flag = lead(i + offset, target);
      if (flag === undefined) break;
      path.push(flag);
    }
    const [status, entry, confirmed] = firstLead(path);
    const returns: Record<number, number | null> = {};
    for (const w of windows) {
      const theme = change(price(i), price(i + w), target),
        spy = change(price(i), price(i + w), "SPY");
      returns[w] = theme !== null && spy !== null ? theme - spy : null;
    }
    return {
      status,
      entry,
      confirmed,
      returns,
      hit: status === "pending" ? null : Number(status === "confirmed"),
    };
  }
  function compare(r: Route) {
    const i = days.indexOf(r.day);
    const pool = boards[i]?.filter((x) => !x.lead) ?? [];
    if (!pool.length || !pool.some((x) => x.t === r.rule.target)) throw Error("invalid eligibility");
    const basket = pool.map((x) => result(i, x.t));
    const concurrent = research.routes.filter((x) => x.day === r.day && x.status === "watch");
    const matched = basket.filter(
      (_, j) => Math.abs(Number(pool[j]?.rank) - Number(r.rank)) <= 2 && pool[j]?.t !== r.rule.target,
    );
    const momentum = basket[concurrent.indexOf(r)];
    if (!momentum) throw Error("missing control");
    const expected = Object.fromEntries(
      windows.map((w) => [w, mean(basket.map((x) => x.returns[w] ?? null))]),
    );
    return {
      cycle: r.cycle,
      day: r.day,
      target: r.rule.target,
      rank: r.rank,
      rs: r.rs,
      ...result(i, r.rule.target),
      random: mean(basket.map((x) => x.hit)),
      near: mean(matched.map((x) => x.hit)),
      expected,
      momentum: momentum.hit,
      control: momentum.returns,
    };
  }
  const rows = research.routes.filter((x) => x.status === "watch").map(compare);
  function summarize(part: typeof rows) {
    const ok = part.filter((x) => x.hit !== null && x.random !== null && x.momentum !== null);
    return {
      n: part.length,
      graded: ok.length,
      hits: ok.filter((x) => x.hit).length,
      rate: mean(ok.map((x) => x.hit)),
      random: mean(ok.map((x) => x.random)),
      near: mean(ok.map((x) => x.near)),
      momentum: mean(ok.map((x) => x.momentum)),
      temporary: ok.filter((x) => x.status === "temporary").length,
      returns: windows.map((w) => {
        const ready = part.filter(
          (x) => x.returns[w] != null && x.expected[w] != null && x.control[w] != null,
        );
        return {
          sessions: w,
          n: ready.length,
          excess: mean(ready.map((x) => x.returns[w] ?? null)),
          median: median(ready.map((x) => Number(x.returns[w]))),
          positive: mean(ready.map((x) => Number(Number(x.returns[w]) > 0))),
          random: mean(ready.map((x) => x.expected[w] ?? null)),
          momentum: mean(ready.map((x) => x.control[w] ?? null)),
        };
      }),
    };
  }
  const first = days.indexOf(rows[0]?.day ?? "");
  const opportunities = [];
  if (first >= 0)
    for (let i = first + 1; i < days.length - 1; i++)
      for (const target of peers) {
        if (lead(i - 1, target) === false && lead(i, target) && lead(i + 1, target)) {
          const found = rows.some(
            (x) =>
              x.target === target && x.status === "confirmed" && days.indexOf(x.day) + Number(x.entry) === i,
          );
          opportunities.push({ target, day: days[i], found });
        }
      }
  return {
    rows,
    all: summarize(rows),
    before: summarize(rows.filter((x) => x.day < "2026-09-01")),
    later: summarize(rows.filter((x) => x.day >= "2026-09-01")),
    lagging: summarize(rows.filter((x) => Number(x.rank) > peers.length / 2)),
    byTheme: Object.fromEntries(
      [...new Set(rows.map((x) => x.target))].map((t) => [t, summarize(rows.filter((x) => x.target === t))]),
    ),
    opportunities,
    digest: hash(rows),
  };
}
function median(list: number[]) {
  if (!list.length) return null;
  const ordered = list.sort((a, b) => a - b);
  return (
    (Number(ordered[Math.floor((list.length - 1) / 2)]) + Number(ordered[Math.floor(list.length / 2)])) / 2
  );
}
