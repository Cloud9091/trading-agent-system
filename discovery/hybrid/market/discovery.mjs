import { z } from "zod";
import { domains, verify } from "../documents.mjs";
import { blocked } from "../experts/analysis.mjs";
import { checkCompany } from "../finance.mjs";
import { asOf } from "../memory/cases.mjs";
import { discoveredFirms } from "../research.mjs";
import { companyReview } from "../review.mjs";
import { expandPrices, relative, snapshot } from "./followers.mjs";
import { et, ticker } from "./prices.mjs";
import { inspectCoverage, orderQuestions, questions } from "./questions.mjs";
import { company } from "./scan.mjs";
import { topicOf } from "./signals.mjs";
import { filterNews } from "./view.mjs";

const clear = (x) => !blocked(x, { sources: [] });
function https(s) {
  try {
    const u = new URL(s);
    return u.protocol === "https:" && !u.username && !u.password && !u.port && clear(s);
  } catch {
    return false;
  }
}
export function screening(articles, cut) {
  // Headline-only data can open a question, never prove a company contract.
  const items = [],
    seen = new Set();
  const words =
    /\b(award(?:s|ed)?|launch\w*|orders?|approv\w+|rollout|contract\w*|capacity|agreement|expand\w*|deliver\w*|adopt\w*|clearance|breakthrough|turnaround|commercial\w+)\b/i;
  for (const x of [...articles].reverse()) {
    if (
      ![x.time, x.available, x.observed].every((t) => Date.parse(t) <= Date.parse(cut)) ||
      !words.test(x.title) ||
      !clear(x.title) ||
      !https(x.url) ||
      !x.symbols?.length ||
      Date.parse(cut) - Date.parse(x.time) > 7 * 86400000
    )
      continue;
    const k = x.title.toLowerCase().replace(/\W/g, "");
    if (seen.has(k)) continue;
    seen.add(k);
    items.push({
      title: x.title,
      url: x.url,
      at: x.time,
      symbols: x.symbols.filter(ticker),
      topic: topicOf(x.title) ?? "기타",
      observed: x.observed,
    });
  }
  return items;
}
export function scanContext(db, input, cut, plan) {
  const past = asOf(db, "I", cut)
    .map((x) => ({
      prior: x.id,
      symbol: x.symbol,
      product: x.product,
      horizon: x.horizon,
      expected: x.body.thesis,
      next: x.body.next,
      invalid: x.body.invalid,
      state: Date.parse(cut) >= x.body.expires ? "expired" : x.body.state,
      at: x.recorded,
    }))
    .slice(-24);
  const recent = orderQuestions(questions(screening(input.articles, cut), input, cut).queue);
  const linked = recent.filter((q) => past.some((x) => q.symbols.includes(x.symbol)));
  const followup = [...new Set([...linked, ...recent])];
  return {
    themes: plan.enabled.includes("follower") ? input.routes.slice(0, 7) : [],
    past,
    at: input.meta.received,
    routes: plan.enabled,
    news: followup.slice(0, 12).map(({ title, url, at, clues, query }) => ({ title, url, at, clues, query })),
  };
}
export async function prepareScan(db, input, cut, plan) {
  const { counts } = await inspectCoverage(screening(input.articles, cut), input, cut);
  return { ...scanContext(db, input, cut, plan), coverage: counts };
}
export function selectCompanies(rows, view) {
  const accepted = [],
    excluded = [];
  for (const raw of rows) {
    const parsed = company.safeParse(raw);
    if (!parsed.success || !clear(raw) || !ticker(raw.symbol) || raw.symbol === view.benchmark) {
      excluded.push({ reason: "기업 식별 또는 공개 범위 확인 필요" });
      continue;
    }
    const x = parsed.data;
    const source = view.news.findLast((n) => n.url === x.sourceUrl);
    if (!source || !https(x.sourceUrl)) {
      excluded.push({ symbol: x.symbol, reason: "당시 확인된 원천 사건 없음" });
      continue;
    }
    x.evidence = x.evidence.filter(
      (e) =>
        https(e.url) &&
        z.iso.date().safeParse(e.day).success &&
        e.day <= et(view.cut).slice(0, 10) &&
        e.fact.trim(),
    );
    x.leader = ticker(x.leader) ? x.leader : "";
    if (source.revision === "withdrawal") x.shortState = x.longState = "withdrawn";
    accepted.push(x);
  }
  return { accepted, excluded };
}
function basePrice(prices, at, group, symbol, leader) {
  const result = relative(prices, at, symbol, leader, group?.members);
  const age = Date.parse(at) - Date.parse(result.end);
  return { ...result, groupId: group?.id ?? null, stale: age > 5 * 86400000 };
}
function comparison(g, x, mode) {
  const industries =
    mode === "themes-only" ? [] : g.filter((y) => y.group === "industry" && y.members.includes(x.symbol));
  const exact = industries.find((y) => y.name === x.theme || y.id === x.groupId);
  if (exact) return exact;
  const groups = g.filter((y) => y.group === "theme" && y.members.includes(x.symbol));
  return (
    groups.find((y) => y.members.includes(x.leader)) ??
    (groups.length === 1 ? groups[0] : industries.length === 1 ? industries[0] : null)
  );
}
function articleEvidence(input, item) {
  return input.articles.find(
    (x) => x.url === item.url && x.title?.includes(item.quote) && item.quote.length >= 18,
  );
}
export async function enrich(view, answer, input = snapshot(view.cut), io = {}) {
  const allNews = filterNews(answer.news ?? view.news, view.cut, Infinity);
  const { accepted, excluded } = selectCompanies(answer.companies, { ...view, news: allNews });
  const discovery = discoveredFirms(accepted);
  const quotes = await (io.prices ?? expandPrices)(input, discovery, view.cut);
  const firms = new Map(),
    docs = new Map(),
    cases = [];
  const inspect = async (item, symbol) => {
    const key = JSON.stringify([item.url, item.quote]);
    if (docs.has(key)) return docs.get(key);
    const match = articleEvidence(input, item);
    const proof = match
      ? { status: "headline", at: match.observed }
      : !item.quote
        ? { status: "missing" }
        : await (io.verify ?? verify)(
            item,
            true,
            [
              ...domains,
              "gcs-web.com",
              "businesswire.com",
              "globenewswire.com",
              "prnewswire.com",
              symbol.toLowerCase() + ".com",
            ],
            view.cut.slice(0, 10),
          );
    docs.set(key, proof);
    return proof;
  };
  for (const x of accepted) {
    const source = allNews.findLast((n) => n.url === x.sourceUrl);
    const original = view.news.find((n) => n.url === source.url && n.quote === source.quote);
    const eventProof = original?.proof?.status === "match" ? original.proof : await inspect(source, x.symbol);
    if (source.revision === "withdrawal" && eventProof.status !== "match")
      x.shortState = x.longState = "conflict";
    const linkedEvents =
      view.calendar
        ?.filter((c) => c.symbols.includes(x.symbol) || c.key === source.eventKey)
        .map(({ day, title, key, status, url }) => ({ day, title, key, status, url })) ?? [];
    for (const e of x.evidence) e.proof = await inspect(e, x.symbol);
    if (!firms.has(x.symbol)) {
      const f = await (io.finance ?? checkCompany)(
        { symbol: x.symbol },
        view.cut.slice(0, 10),
        true,
        view.cut,
      );
      firms.set(x.symbol, { status: f.status, observed: f.at, values: f.values, knownAt: f.knownAt });
    }
    const group = comparison(input.groups, x, io.groups);
    const price = basePrice(input.prices, view.cut, group, x.symbol, x.leader);
    const market = input.prices.SPY ?? {},
      own = input.prices[x.symbol] ?? {};
    const start = Object.keys(market)
      .sort()
      .filter((d) => d < source.date)
      .at(-1);
    const delta = (s) =>
      start && s[start] > 0 && s[price.end] > 0 ? 100 * (s[price.end] / s[start] - 1) : null;
    price.around = { from: start ?? null, company: delta(own), index: delta(market) };
    cases.push({
      ...x,
      review: companyReview(x),
      source,
      linkedEvents,
      origin: source.eventKey || source.url,
      event: source.headline,
      eventDate: source.date,
      eventProof,
      finance: firms.get(x.symbol),
      price,
      volume: quotes[x.symbol] ?? null,
    });
  }
  const questions = screening(input.articles, view.cut);
  const gaps = [];
  if (!view.market?.summary) gaps.push("시장 종합 응답 없음");
  if (!view.headlines) gaps.push("실시간 기사 피드 공백");
  if (!view.macro) gaps.push("매크로 공백");
  return {
    view: view.id,
    cut: view.cut,
    received: new Date().toISOString(),
    cases,
    excluded,
    findings: answer.findings,
    gaps,
    questions,
    meta: input.meta,
    groups: input.groups,
    routes: input.routes,
    prompt: view.promptHash,
    budget: view.receipt?.usage,
    provider: view.receipt?.provider,
    model: view.receipt?.model,
  };
}
