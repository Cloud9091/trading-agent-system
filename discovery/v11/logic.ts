import { z } from "zod";
import { hash, priceState } from "../domain.ts";
import { board, type Tape } from "../market.ts";
import { axes, type Direction, type Observation, type Pair } from "./types.ts";

export const evidence = z.strictObject({
  observation: z.string(),
  issuer: z.string().regex(/^[A-Z0-9.-]{1,12}$/),
  role: z.enum(["leader", "challenger", "turnaround", "supplier"]),
  path: z.enum(["external", "savings", "pricing"]),
  scope: z.enum(["buyer", "purchase", "capacity", "cost", "pricing", "margin", "exposure", "counter"]),
  origin: z.string().min(1),
  day: z.iso.date(),
  ref: z.url({ protocol: /^https$/ }),
  direct: z.boolean(),
  retracts: z.string().nullable(),
  id: z.string().min(1),
});
export const diligence = z.strictObject({
  issuer: z.string(),
  day: z.iso.date(),
  ref: z.url({ protocol: /^https$/ }),
  price: z.number().min(0).max(1).nullable(),
  mentions: z.number().min(0).max(1).nullable(),
  forecasts: z.number().min(0).max(1).nullable(),
  perShare: z.boolean(),
  riskClear: z.boolean(),
  quality: z.boolean(),
  dilution: z.boolean(),
  debt: z.boolean(),
  liquid: z.boolean(),
  concentration: z.boolean(),
  runway: z.number().nonnegative(),
  catalystDays: z.number().nonnegative(),
});
export type Proof = z.infer<typeof evidence>;
export type Metrics = z.infer<typeof diligence>;
export type Screen = { proof: Proof[]; metrics: Metrics[] };
export const empty: Screen = { proof: [], metrics: [] };
export function diligenceAt(id: string, screen: Screen, asOf: string) {
  const facts = screen.proof.filter((x) => x.observation === id && x.day <= asOf);
  const active = facts.filter(
    (x) =>
      !x.retracts &&
      !facts.some(
        (c) => c.issuer === x.issuer && c.retracts === x.id && c.day >= x.day && c.origin === x.origin,
      ),
  );
  return [...new Set(active.map((x) => x.issuer))].map((issuer) => {
    const scoped = active.filter((x) => x.issuer === issuer);
    const m = screen.metrics
      .filter((x) => x.issuer === issuer && x.day <= asOf)
      .sort((a, b) => b.day.localeCompare(a.day))[0];
    const priced = m ? priceState(m.price, m.mentions, m.forecasts) : "unknown";
    const requirements = {
      external: ["buyer", "purchase", "capacity", "exposure"],
      savings: ["cost", "margin", "exposure"],
      pricing: ["pricing", "margin", "exposure"],
    };
    const paths = [...new Set(scoped.map((x) => x.path))].map((path) => {
      const refs = scoped.filter((x) => x.path === path);
      const missing = requirements[path].filter((s) => {
        const evidence = refs.filter((x) => x.scope === s);
        return !evidence.some((x) => x.direct) && new Set(evidence.map((x) => x.origin)).size < 2;
      });
      return { path, missing, opposed: refs.some((x) => x.scope === "counter"), refs: refs.map((x) => x.id) };
    });
    const exposed = paths.some((p) => p.missing.length === 0 && !p.opposed);
    const fresh = m && Date.parse(asOf) - Date.parse(m.day) <= 7 * 86400000;
    const eligible =
      exposed &&
      priced === "low" &&
      !!fresh &&
      m.quality &&
      m.riskClear &&
      m.perShare &&
      m.dilution &&
      m.debt &&
      m.liquid &&
      m.concentration &&
      m.runway > m.catalystDays;
    return {
      issuer,
      paths,
      role: scoped[0]?.role,
      exposed,
      priced,
      eligible,
      asOf,
      metricsDay: m?.day ?? null,
    };
  });
}
const compare = (a: number, b: number): Direction => (a === b ? "flat" : a > b ? "up" : "down");
export function assess(x: Observation, idea: Pair["idea"]) {
  const dimensions = axes.map((axis) => {
    const facts = x.facts.filter((f) => f.axis === axis);
    return {
      axis,
      outlook: idea[axis],
      facts: facts.map((f) => ({
        ...f,
        delta: f.prior === null ? null : f.now - f.prior,
        observed: f.prior === null ? "unknown" : compare(f.now, f.prior),
        surprise: f.basis === "consensus" && f.prior !== null ? compare(f.now, f.prior) : "unknown",
      })),
    };
  });
  // Volume and price refer to the same service, period and denominator.
  const unit = x.facts.find((f) => f.metric === "단가" && f.unit === "USD/unit" && f.basis === "previous");
  const volume = x.facts.find(
    (f) => f.metric === "유료 작업량" && f.unit === "unit" && f.basis === "previous",
  );
  const spending =
    unit?.prior &&
    unit.prior > 0 &&
    volume?.prior &&
    volume.prior > 0 &&
    unit.baselineAsOf === volume.baselineAsOf &&
    unit.now >= 0 &&
    volume.now >= 0
      ? (unit.now * volume.now) / (unit.prior * volume.prior)
      : null;
  return { dimensions, spending, spendingDirection: spending === null ? "unknown" : compare(spending, 1) };
}
export function draft(x: Observation, pair: Pair, day: string, screen: Screen) {
  const { idea, critic } = pair;
  const changes = assess(x, idea);
  const companies = diligenceAt(`${x.id}@${hash(idea.topic.trim()).slice(0, 16)}`, screen, day);
  const upstream = diligenceAt(x.id, screen, day);
  const topic = idea.topic.trim();
  const basket = critic.proxy === "none" || critic.fit === "none" ? null : critic.proxy;
  const strong = companies.some((c) => c.exposed);
  const verified = companies.some((c) => c.eligible);
  const checkable = x.facts.filter((f) => f.prior !== null && f.prior !== f.now).length;
  const grade =
    critic.verdict !== "consider" ? critic.verdict : verified ? "eligible" : strong ? "company" : "early";
  return {
    id: `g11-${hash([x.id, topic, pair.keys]).slice(0, 22)}`,
    x,
    day,
    topic,
    changes,
    idea,
    critic,
    conditions: pair.conditions,
    companies,
    upstream,
    keys: pair.keys,
    grade,
    basket,
    priorities: [
      Number(checkable > 0 || x.tags.includes("계약 또는 선정")),
      Number(strong),
      Number(companies.some((c) => c.priced === "low")),
      Number(axes.some((k) => idea[k] !== "unknown")),
    ],
    horizons: [
      { name: "rotation", check: idea.rotation, due: 63 },
      { name: "growth", check: idea.growth, due: 252 },
    ],
    risk: idea.invalid,
  };
}
export type Draft = ReturnType<typeof draft>;
export type Card = Draft & {
  state: string;
  previous: string | null;
  rank: number | null;
  leading: boolean | null;
  proxyUse: "primary" | "diagnostic" | "unmapped";
};
export type Resolve = (event: Observation) => Pair | undefined;
export function choose(observations: Observation[], tape: Tape, resolve: Resolve, screen: Screen = empty) {
  const dates = Object.keys(tape)
    .filter((d) => tape[d]?.SPY)
    .sort();
  const byDay = new Map<string, Draft[]>(),
    seen = new Set<string>(),
    log: { id: string; day: string; why: string }[] = [];
  const challenged = new Map<string, string>();
  const history = new Map<string, Observation>();
  const sorted = observations
    .slice()
    .sort(
      (a, b) =>
        a.day.localeCompare(b.day) ||
        Number(!!a.supersedes) - Number(!!b.supersedes) ||
        a.id.localeCompare(b.id),
    );
  for (const x of sorted) {
    const d = dates.find((d) => d > x.day);
    const why = (why: string) => log.push({ id: x.id, day: d ?? x.day, why });
    if (!d) {
      why("pending");
      continue;
    }
    if (history.has(x.id)) throw Error("duplicate id");
    history.set(x.id, x);
    if (x.rights !== "derived") {
      why("private");
      continue;
    }
    if ((seen.has(x.origin) || seen.has(`digest:${x.digest}`)) && !x.supersedes) {
      why("repeat");
      continue;
    }
    seen.add(x.origin);
    seen.add(`digest:${x.digest}`);
    if (x.supersedes) {
      const old = history.get(x.supersedes);
      if (!old || old.id === x.id || old.rights !== "derived") {
        why("unknown-original");
        continue;
      }
      if (!challenged.has(old.id)) challenged.set(old.id, d);
      why("correction");
      continue;
    }
    const pair = resolve(x);
    if (!pair) {
      why("missing-review");
      continue;
    }
    const batch = byDay.get(d) ?? [];
    batch.push(draft(x, pair, d, screen));
    byDay.set(d, batch);
  }
  const lastCase = new Map<string, string>();
  const prior = new Map<string, { day: string; id: string }>(),
    cards: Card[] = [];
  for (const [day, items] of byDay) {
    const i = dates.indexOf(day);
    const market = board(tape[dates[i - 20] ?? ""], tape[day]);
    let slots = 3;
    items.sort((a, b) => {
      for (const [j, n] of a.priorities.entries()) {
        const gap = Number(b.priorities[j]) - n;
        if (gap) return gap;
      }
      return a.id.localeCompare(b.id);
    });
    for (const item of items) {
      const key = item.topic.toLowerCase().replace(/\s/g, "");
      const older = prior.get(key);
      const quote = market?.find((x) => x.t === item.basket);
      const proxyUse = !item.basket ? "unmapped" : item.critic.fit === "direct" ? "primary" : "diagnostic";
      let state = "watch";
      if (item.grade === "reject" || item.grade === "hold") state = item.grade;
      else if (challenged.get(item.x.id) === day) state = "challenged";
      else if (
        item.x.facts.length &&
        item.x.facts.every((f) => f.prior !== null && f.now === f.prior && f.basis !== "previous")
      )
        state = "priced-in";
      else if (older && i - dates.indexOf(older.day) < 6) state = "repeat";
      else if (!slots) state = "cap";
      else {
        slots--;
        prior.set(key, { day, id: item.id });
      }
      cards.push({
        ...item,
        state,
        previous: lastCase.get(key) ?? null,
        rank: quote?.rank ?? null,
        leading: quote?.lead ?? null,
        proxyUse,
      });
      lastCase.set(key, item.id);
    }
  }
  return { cards, log, corrections: [...challenged].map(([id, day]) => ({ id, day })) };
}
