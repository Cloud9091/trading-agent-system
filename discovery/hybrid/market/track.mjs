import { priorSessionQuote } from "../../../scripts/toss/calendar.mjs";
import { privateTable } from "../experts/db.mjs";
import { observeRisk } from "../experts/paper.mjs";
import { hash } from "../store.mjs";
import { rankCalendar } from "./calendar.mjs";
import { earnings, equity, headlines, priceAlerts } from "./live.mjs";
import { et, unique } from "./prices.mjs";
import {
  activeSignals,
  fromDaily,
  routeReviews,
  selectLeads,
  storeSignals,
  topicOf,
  topicsFor,
} from "./signals.mjs";
export function latest(db) {
  const row = db.get("SELECT body FROM pulses ORDER BY cut DESC LIMIT 1");
  return row ? JSON.parse(row.body) : null;
}
export function daily(db) {
  const row = db.get("SELECT * FROM market_views ORDER BY cutoff DESC LIMIT 1");
  if (!row) return null;
  const result = JSON.parse(row.body);
  if (hash(result) !== row.id) throw Error("snapshot mismatch");
  return { ...result, id: row.id };
}
export function companyDates(prev, rows, cut) {
  const items = [...prev];
  for (const row of rows) {
    if (row.error || !row.day) continue;
    const i = items.findIndex((x) => x.symbol === row.symbol && x.day > et(cut).slice(0, 10));
    if (i >= 0) {
      const x = items[i];
      items[i] = { ...row, was: x.day !== row.day ? x.day : "", frozen: x.eps === row.eps ? x.frozen : cut };
    } else if (!items.some((x) => x.symbol === row.symbol && x.day === row.day))
      items.push({ ...row, frozen: cut });
  }
  return items.map((x) => ({ ...x, due: x.day <= et(cut).slice(0, 10) }));
}
export async function track(db, api, cut, onRisk = () => {}, calendarTask) {
  const previous = latest(db),
    view = daily(db);
  const changes = storeSignals(db, fromDaily(view), cut);
  // Persist each risk batch before waiting on the other feed or company research.
  function deliver(rows) {
    changes.push(...storeSignals(db, rows, cut));
    onRisk(activeSignals(db).filter((x) => x.risk));
  }
  const [feed, market] = await Promise.all([
    headlines(api, cut, deliver, previous),
    equity(api, cut)
      .catch(() => null)
      .then((r) => {
        deliver(priceAlerts(r, cut));
        return r;
      }),
  ]);
  const signals = activeSignals(db).sort((a, b) => Date.parse(b.available) - Date.parse(a.available));
  const current = signals.filter((x) => Date.parse(cut) - Date.parse(x.available) <= 86400000);
  const risks = current.filter((x) => x.risk).sort((a, b) => b.risk - a.risk);
  const leads = selectLeads(current);
  const jobs = routeReviews(db, current);
  const symbols = unique([
    ...db.all("SELECT DISTINCT symbol FROM paths").map((x) => x.symbol),
    ...leads.flatMap((x) => x.symbols),
  ]).slice(0, 8);
  const rows = await earnings(api, cut, symbols);
  const gaps = [...feed.gaps];
  const lastGood = feed.pending.length ? previous?.lastGood : cut;

  const sessions = await calendarTask;
  if (
    !priorSessionQuote(sessions?.US, market, cut) &&
    (!market?.indices.length || market.stale || market.date !== et(cut).slice(0, 10))
  )
    gaps.push("당일 지수 급변 판정 보류 · 시세 시점 또는 지연 확인 필요");
  if (!view) gaps.push("일일 브리핑 미수집");
  if (rows.some((x) => x.error)) gaps.push("일부 기업 일정 조회 실패");
  const calendar = rankCalendar(
    (view?.calendar ?? []).map((x, i) => ({
      ...x,
      topic: topicOf(x.title),
      rank: previous?.calendar.find((p) => p.key === x.key)?.rank ?? x.rank ?? i + 1,
    })),
    cut,
    current.filter((x) => x.risk).flatMap((x) => [x, ...topicsFor(x.title).map((topic) => ({ topic }))]),
  );
  const report = {
    cut,
    lastGood,
    sessions,
    gaps,
    start: feed.start,
    pending: feed.pending,
    feedCount: feed.entries.length,
    market,
    dailyCut: view?.cut,
    thesis: view?.thesis,
    calendar,
    companies: companyDates(previous?.companies ?? [], rows, cut),
    checked: symbols.length,
    changes,
    jobs,
    risks,
    olderRisks: signals.filter((x) => x.risk && Date.parse(cut) - Date.parse(x.available) > 86400000).length,
    updates: view?.reviews?.filter((x) => x.canceled || x.correctedAt) ?? [],
    leads,
    linked: current.filter((x) => x.links.length),
    corrections: signals.filter((x) => x.previous || x.unconfirmed),
    recent: current
      .slice(0, 100)
      .map(({ title, url, available, topic, publisher, time, source, date, value }) => ({
        title,
        url,
        available,
        topic,
        publisher,
        time,
        source,
        date,
        value,
      })),
  };
  db.run("INSERT INTO pulses VALUES(?,?)", cut, JSON.stringify(report));
  if (privateTable(db)) observeRisk(db, report);
  return report;
}
