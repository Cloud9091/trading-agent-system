import { z } from "zod";
import { incident } from "../contracts.ts";
import { domains, shareReads, verify } from "../documents.mjs";
import { hash } from "../store.mjs";
import { calendarAt } from "./calendar.mjs";
import { fromScan, representative } from "./ideas.mjs";

export { calendarAt };

import { feed, releases } from "./feed.mjs";
import { et, move, prices, ticker, unique } from "./prices.mjs";

const trusted = [
  ...domains,
  "gov",
  "apnews.com",
  "businessday.co.za",
  "reuters.com",
  "cnbc.com",
  "ft.com",
  "ecb.europa.eu",
  "imf.org",
  "oecd.org",
];
const isDate = (x) => z.iso.date().safeParse(x).success;
const instant = (x) => z.iso.datetime({ offset: true }).safeParse(x).success;
function clean(row) {
  const time = instant(row.time) ? row.time : "";
  return { ...row, symbols: unique(row.symbols).slice(0, 2), time };
}
export function filterNews(rows, cut) {
  const seen = new Set();
  return rows
    .map(clean)
    .filter((x) => {
      if (
        !isDate(x.date) ||
        x.date > et(cut).slice(0, 10) ||
        (x.time && Date.parse(x.time) > Date.parse(cut))
      )
        return false;
      const k = `${x.url.split("#")[0]}|${x.eventKey}`;
      if (!/^https:\/\//i.test(x.url)) return false;
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 6);
}
export function actions(view) {
  const out = [];
  for (const x of view.news) {
    if (x.revision && x.revision !== "new") continue;
    const kind = { risk: "risk-review", monitor: "path-review", discovery: "research" }[x.route];
    const input = incident.safeParse({
      id: `market-${hash(x.url).slice(0, 16)}`,
      event: [x.headline, x.fact].join(" ").slice(0, 700),
      url: x.url,
      day: x.date,
    });
    const followups = view.selection?.followups.filter((q) =>
      view.selection.ideas.some((i) => i.id === q.idea && i.sourceUrl === x.url),
    );
    const follow = followups?.[0];
    const payload = {
      ...(view.paths && followups?.length && kind === "research" ? { followups } : {}),
      ...(view.paths && kind === "research"
        ? { branches: view.paths.find((p) => p.sourceUrl === x.url)?.branches ?? [], revision: x.revision }
        : {}),
      ...(follow ? { followup: follow } : {}),
      eventKey: x.eventKey,
      reason: x.impact,
      source: x.url,
      symbols:
        view.selection && kind === "research"
          ? [...new Set(view.selection.candidates.filter((c) => c.sourceUrl === x.url).map((c) => c.symbol))]
          : x.symbols,
      proof: x.proof.status,
      // Private handoff to the follow-up investigation. The public request holds the incident only.
      ...(view.selection && kind === "research"
        ? {
            evidence: {
              eventKey: x.eventKey,
              revision: x.revision ?? "new",
              source: x.url,
              url: x.url,
              quote: x.quote ?? "",
              ...(x.locator ? { locator: x.locator } : {}),
              observation: x.fact ?? "",
              knownAt: view.recorded ?? view.cut ?? null,
              proof: x.proof,
            },
          }
        : {}),
      incident:
        kind === "research" && input.success
          ? follow
            ? { ...input.data, event: input.data.event.slice(0, 470) + " · " + follow.question.slice(0, 220) }
            : input.data
          : null,
    };
    const revision =
      view.paths && kind === "research" ? [payload.incident, payload.followups, payload.branches] : [];
    out.push({ id: hash([kind, x.url, x.date, ...revision]), kind, payload });
  }
  return out;
}
export async function collect(result, previous, online) {
  const { cut, answer: a, receipt } = result;
  const news = filterNews(a.news, cut);
  const benchmark = ticker(a.benchmark) ? a.benchmark : "";
  const rows = [...news, ...a.calendar.slice(0, 10).map((x) => ({ ...x }))];
  const follow = (previous?.reviews ?? []).filter(
    (x) => Date.parse(cut) - Date.parse(x.date) < 10 * 86400000,
  );
  const due =
    previous?.calendar.filter((x) => news.some((n) => n.eventKey === x.key)).flatMap((x) => x.symbols) ?? [];
  const [market, headlines, macro] = await Promise.all([
    prices(
      [benchmark, ...due, ...news.flatMap((x) => x.symbols), ...follow.flatMap((x) => x.symbols ?? [])],
      cut,
      online,
    ),
    feed(cut, online),
    releases(cut, online),
  ]);
  const read = shareReads();
  for (const x of rows) x.proof = await verify(x, online, trusted, cut.slice(0, 10), read);
  for (const item of news)
    item.moves = item.symbols.map((s) => move(market, s, benchmark, item)).filter(Boolean);
  const recorded = new Date().toISOString();
  const selection = a.ideas ? fromScan(a, news, recorded) : null;
  const { calendar, reviews, retired } = calendarAt(previous, rows.slice(news.length), news, cut, recorded);
  for (const r of follow) if (!reviews.some((x) => x.key === r.key)) reviews.push({ ...r });
  for (const r of reviews) {
    if (r.canceled || r.nextMoves?.length) continue;
    r.benchmark ??= benchmark;
    const measure = (offset) => r.symbols.map((s) => move(market, s, r.benchmark, r, offset)).filter(Boolean);
    const first = measure(0);
    if (first.length) r.moves = first;
    r.nextMoves = measure(1);
  }
  return {
    cut,
    recorded,
    prior: result.prior,
    previous: previous?.thesis ?? "",
    receipt,
    promptHash: hash(result.prompt),
    ...(a.paths
      ? {
          paths: a.paths.filter((p) =>
            news.some((n) => n.url === p.sourceUrl && n.route === "discovery" && n.revision === "new"),
          ),
        }
      : {}),
    thesis: a.thesis,
    expectation: a.expectation,
    concern: a.concern,
    alternative: a.alternative,
    gaps: a.gaps,
    ...(selection ? { selection } : {}),
    opportunity: selection
      ? representative(selection)
      : news.some((x) => x.url === a.opportunity.sourceUrl)
        ? a.opportunity
        : null,
    benchmark,
    news,
    calendar,
    retired,
    reviews,
    market,
    headlines,
    macro,
    omitted: a.news.length - news.length,
  };
}
