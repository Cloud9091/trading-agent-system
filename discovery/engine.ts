import { candidates, classify, hash, peers, priceState, type Rule, rules, type Source } from "./domain.ts";
import { board, type Tape } from "./market.ts";
export type Route = {
  event: Source;
  rule: Rule;
  day: string;
  rank: number | null;
  rs: number | null;
  status: string;
  phase: string;
  cycle: string;
  previous: string | null;
  firms: ReturnType<typeof candidates>;
  review: ReturnType<typeof review>;
  priced: string;
  motif: string;
};
export type Intake = { event: Source; day: string; kind: string; topic: string };
export type Research = {
  routes: Route[];
  intake: Intake[];
  scans: { day: string; reverse: string[]; neglected: string[] }[];
  pending: string[];
};
export function review(r: Rule) {
  return {
    counter: r.counter,
    weakest: r.via,
    confirm: r.confirm,
    disprove: "해당 외부 발주 취소 또는 자체 공급 확인",
    growth: "두 차례 결산에서 관련 매출 증가와 마진 유지 확인",
  };
}
export function brainstorm(x: Source) {
  return x.title
    .replace(/\b(?:NVIDIA|NASA|announces?|introduces?|the|and|for|of|with|to)\b/gi, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3)
    .slice(0, 5)
    .join(" ")
    .slice(0, 90);
}
export function select(
  events: Source[],
  tape: Tape,
  library = rules,
  reviewer: typeof review | null = review,
) {
  const dates = Object.keys(tape)
    .filter((k) => tape[k]?.SPY)
    .sort();
  const ordered = events
    .slice()
    .sort(
      (a, b) => (a.availableDay ?? a.day).localeCompare(b.availableDay ?? b.day) || a.id.localeCompare(b.id),
    );
  const byDay = new Map<string, Source[]>();
  const pending: string[] = [];
  for (const event of ordered) {
    const d = dates.find((d) => d > event.day && d > (event.availableDay ?? event.day));
    if (!d) {
      pending.push(event.id);
      continue;
    }
    const bucket = byDay.get(d) ?? [];
    bucket.push(event);
    byDay.set(d, bucket);
  }
  const seen = new Set<string>(),
    origins = new Set<string>();
  const last = new Map<string, { index: number; cycle: string }>(),
    signal = new Map<string, number>();
  const routes: Route[] = [],
    intake: Intake[] = [],
    scans: Research["scans"] = [];
  const live = new Map<string, Route[]>();
  for (const [i, day] of dates.entries()) {
    const now = board(tape[dates[i - 20] ?? ""], tape[day]);
    if (i % 5 === 0 && now)
      scans.push({
        day,
        reverse: now.filter((x) => x.lead && !last.has(x.t)).map((x) => x.t),
        neglected: now.slice(-6).map((x) => x.t),
      });
    const batch: Route[] = [];
    for (const event of byDay.get(day) ?? []) {
      const origin = event.origin ?? event.url.split(/[?#]/)[0] ?? event.id;
      const key = hash([origin, event.digest]);
      if (seen.has(key) || (!event.supersedes && origins.has(origin))) {
        intake.push({ event, day, kind: "duplicate", topic: origin });
        continue;
      }
      seen.add(key);
      origins.add(origin);
      const group = classify(event, library);
      if (event.supersedes) {
        for (const item of live.get(event.supersedes) ?? []) {
          intake.push({ event, day, kind: "challenge", topic: item.cycle });
        }
        live.delete(event.supersedes);
      }
      intake.push({ event, day, kind: group.kind, topic: brainstorm(event) });
      for (const rule of group.routes) {
        const prev = last.get(rule.target);
        const phase = !prev ? "new" : i - prev.index > 21 ? "neglected" : "spread";
        const price = now?.find((x) => x.t === rule.target);
        const cycle = `c-${hash([event.id, rule.key]).slice(0, 20)}`;
        const row: Route = {
          event,
          rule,
          cycle,
          previous: prev?.cycle ?? null,
          day,
          rank: price?.rank ?? null,
          rs: price?.rs ?? null,
          phase,
          priced: priceState(price ? 1 - price.rank / peers.length : null, null, null),
          firms: candidates(event, rule),
          motif: hash([origin, rule.key]),
          review: (reviewer ?? review)(rule),
          status: !reviewer
            ? "missing-review"
            : !price
              ? "missing-price"
              : price.lead
                ? "already-leading"
                : "pending",
        };
        batch.push(row);
        if (reviewer) {
          const items = live.get(event.id) ?? [];
          items.push(row);
          live.set(event.id, items);
        }
        last.set(rule.target, { index: i, cycle });
      }
    }
    // No price ranking in idea generation. Suppress repeated bets on a theme over overlapping 5+1 day windows.
    const sorted = batch.sort((a, b) => a.cycle.localeCompare(b.cycle));
    let picks = 0;
    for (const item of sorted) {
      if (item.status === "pending") {
        if (i - (signal.get(item.rule.target) ?? -100) < 6) item.status = "overlap";
        else if (picks >= 3) item.status = "daily-cap";
        else {
          item.status = "watch";
          signal.set(item.rule.target, i);
          picks++;
        }
      }
      routes.push(item);
    }
  }
  return { routes, intake, scans, pending };
}
