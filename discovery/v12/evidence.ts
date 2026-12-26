import { z } from "zod";
import { hash } from "../domain.ts";
import { type Route, ticker } from "./research.ts";

const iso = z.iso.datetime({ offset: true });
const link = z.url({ protocol: /^https$/ });
export const fact = z
  .strictObject({
    id: z.string().min(1),
    subject: z.string().min(1),
    issuer: ticker.nullable(),
    relation: z.enum([
      "mention",
      "business",
      "sales",
      "orders",
      "margin",
      "adoption",
      "cost",
      "risk",
      "thesis",
    ]),
    polarity: z.enum(["clue", "supports", "challenges", "retract"]),
    origin: z.string().min(1),
    url: link,
    available: iso,
    observed: iso,
    expiry: iso,
    detail: z.string().min(1).max(230),
    direct: z.boolean(),
    replaces: z.string().nullable(),
    window: z.enum(["both", "rotation", "growth"]),
  })
  .refine(
    (x) =>
      Date.parse(x.expiry) > Date.parse(x.available) && (x.polarity === "retract") === (x.replaces !== null),
  );
export type Fact = z.infer<typeof fact>;
export const digest = (x: Omit<Fact, "id">) => fact.parse({ ...x, id: hash(x) });
export const later = (time: string, n: number) => new Date(Date.parse(time) + n * 86400000).toISOString();
export function norm(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
export const subject = (term: string) => `product:${norm(term)}`;
export const routeId = (key: string) => `case:${key}`;
export function relevant(text: string, term: string) {
  const needle = norm(term);
  return (
    needle.length >= 3 &&
    !" revenue cost of revenue net income sales margin market data ".includes(` ${needle} `) &&
    ` ${norm(text)} `.includes(` ${needle} `)
  );
}
export type News = {
  url: string | null;
  time: string | null;
  available: string | null;
  title: string | null;
  instruments: string[];
  story: string;
};
export function searchClues(rows: News[], r: Route, end: string) {
  const seen = new Set<string>(),
    out = [];
  for (const x of rows) {
    if (
      !x.time ||
      !x.available ||
      !x.title ||
      !link.safeParse(x.url).success ||
      !(Date.parse(x.time) <= Date.parse(end) && Date.parse(x.available) <= Date.parse(end))
    )
      continue;
    const words = norm(x.title).split(" ");
    const terms = new Set(
      r.terms
        .concat(r.query, r.counterQuery)
        .flatMap((s) => norm(s).split(" "))
        .filter(
          (t) =>
            t.length >= 4 &&
            ![
              "rise",
              "growth",
              "order",
              "orders",
              "costs",
              "cost",
              "spending",
              "demand",
              "supply",
              "cuts",
              "increase",
              "fall",
              "weak",
              "higher",
              "raise",
              "revenue",
              "expansion",
              "decline",
              "usage",
              "delays",
              "software",
              "sales",
              "lower",
              "investment",
              "adoption",
            ].includes(t),
        ),
    );
    const anchors = new Set(r.terms.flatMap((s) => norm(s).split(" ")).filter((t) => terms.has(t)));
    const matches = words.filter((w) => terms.has(w));
    const linked =
      r.firms.some((f) => x.instruments.includes(`security:${f.symbol}`)) &&
      matches.some((t) => anchors.has(t));
    if (
      !linked &&
      !r.terms.some((t) => relevant(x.title ?? "", t)) &&
      (!matches.some((t) => anchors.has(t)) || new Set(matches).size < 2)
    )
      continue;
    const key = norm(x.title);
    if (seen.has(x.story) || seen.has(key)) continue;
    seen.add(x.story);
    seen.add(key);
    out.push({
      story: x.story,
      url: String(x.url),
      available: new Date(Math.max(Date.parse(x.time), Date.parse(x.available))).toISOString(),
      symbols: [
        ...new Set(
          x.instruments
            .filter((i) => i.startsWith("security:"))
            .map((i) => i.slice(9))
            .filter((i) => ticker.safeParse(i).success),
        ),
      ],
    });
  }
  return out;
}
export type Business = {
  symbol: string;
  cik: string;
  url: string;
  time: string;
  content: string;
  accession: string;
  partial: boolean;
};
export function matches(f: Business, r: Route, end: string) {
  if (!(Date.parse(f.time) <= Date.parse(end)) || !/^https:\/\/www.sec.gov\//.test(f.url)) return [];
  return r.terms.filter((t) => relevant(f.content, t));
}
const row = z.object({
  end: z.iso.date(),
  lines: z.array(
    z.object({
      line: z.string(),
      value: z.number(),
      unit: z.literal("USD"),
      start: z.iso.date(),
      sources: z
        .array(
          z.object({
            accepted_at: iso,
            cik: z.string().regex(/^\d+$/),
            form: z.enum(["10-K", "10-Q"]),
            accession: z.string().regex(/^\d{10}-\d\d-\d{6}$/),
          }),
        )
        .min(1),
    }),
  ),
});
export function numbers(periods: unknown, end: string, cik?: string) {
  const data = row
    .array()
    .min(2)
    .safeParse(Array.isArray(periods) ? periods.slice(0, 2) : []);
  if (!data.success) return null;
  const quarters = data.data.map((p) => {
    const revenue = p.lines.find((l) => l.line === "Revenue"),
      income = p.lines.find((l) => l.line === "Net Income (Loss)");
    if (!revenue || revenue.value <= 0 || !income || revenue.start !== income.start) return undefined;
    const length = (Date.parse(p.end) - Date.parse(revenue.start)) / 86400000;
    const src = p.lines.flatMap((l) => l.sources);
    const last = src.sort((a, b) => Date.parse(b.accepted_at) - Date.parse(a.accepted_at))[0];
    if (
      !last ||
      length < 76 ||
      length > 105 ||
      src.some((s) => s.cik !== last.cik || Date.parse(s.accepted_at) > Date.parse(end)) ||
      (cik && last.cik !== cik)
    )
      return undefined;
    return {
      end: p.end,
      sales: revenue.value,
      profit: income.value,
      margin: (100 * income.value) / revenue.value,
      cik: last.cik,
      available: last.accepted_at,
      url: `https://www.sec.gov/Archives/edgar/data/${Number(last.cik)}/${last.accession.replaceAll("-", "")}/${last.accession}-index.html`,
    };
  });
  const [a, b] = quarters;
  if (!a || !b || a.cik !== b.cik || a.available <= b.available) return null;
  const gap = (Date.parse(a.end) - Date.parse(b.end)) / 86400000;
  if (gap < 76 || gap > 105) return null;
  return {
    current: a,
    previous: b,
    salesChange: 100 * (a.sales / b.sales - 1),
    marginChange: a.margin - b.margin,
    turnedPositive: a.profit > 0 && b.profit <= 0,
  };
}
export function active(rows: Fact[], at: string, live: boolean) {
  const ms = Date.parse(at);
  if (!Number.isFinite(ms)) throw Error("invalid cutoff");
  const known = rows.filter((x) => Date.parse(x.available) <= ms && (!live || Date.parse(x.observed) <= ms));
  return known.filter(
    (x) =>
      x.polarity !== "retract" &&
      Date.parse(x.expiry) > ms &&
      !known.some(
        (y) =>
          y.polarity === "retract" &&
          y.replaces === x.id &&
          y.origin === x.origin &&
          y.subject === x.subject &&
          y.issuer === x.issuer &&
          Date.parse(y.available) >= Date.parse(x.available),
      ),
  );
}
// Only a reviewed fact can change the investment proposition. A filing mention is a search lead.
export function judge(rows: Fact[], key: string, window: "rotation" | "growth", at: string, live = false) {
  const scope = rows.filter(
    (x) =>
      x.subject === routeId(key) && x.relation === "thesis" && (x.window === window || x.window === "both"),
  );
  const facts = active(scope, at, live);
  const risk = active(
    rows.filter(
      (x) =>
        x.subject === routeId(key) && x.relation === "risk" && (x.window === "both" || x.window === window),
    ),
    at,
    live,
  ).filter((x) => x.polarity === "challenges");
  function credible(side: "supports" | "challenges") {
    const sources = facts.filter((x) => x.polarity === side);
    return sources.some((x) => x.direct) || new Set(sources.map((x) => x.origin)).size >= 2;
  }
  const plus = credible("supports"),
    minus = credible("challenges");
  const stale = scope.some(
    (x) =>
      x.polarity !== "retract" &&
      Date.parse(x.available) <= Date.parse(at) &&
      (!live || Date.parse(x.observed) <= Date.parse(at)),
  );
  const state = minus
    ? plus
      ? "conflict"
      : "challenged"
    : plus
      ? "supported"
      : !facts.length && stale
        ? "stale"
        : "inferred";
  return {
    state,
    refs: [...facts, ...risk].map((x) => x.id).sort(),
    riskReview:
      risk.length > 0 || minus || state === "stale" || facts.some((x) => x.polarity === "challenges"),
  };
}
export function knowledge(rows: Fact[], r: Route, at: string, live = false) {
  const terms = new Set(r.terms.map(subject));
  return active(rows, at, live).filter((x) => terms.has(x.subject));
}
export function extra(rows: ReturnType<typeof searchClues>, r: Route) {
  const freq = new Map<string, number>();
  for (const x of rows) {
    if (x.symbols.some((s) => r.firms.some((f) => f.symbol === s))) continue;
    for (const symbol of x.symbols) freq.set(symbol, (freq.get(symbol) ?? 0) + 1 / x.symbols.length);
  }
  return [...freq].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
}
