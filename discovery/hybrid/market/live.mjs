import { loadSettings, resolvePaths } from "../../../dist/config/index.js";
import { TauricClient } from "../../../dist/data/tauric/client.js";
import { memo } from "../store.mjs";
import { et, summarize, unique } from "./prices.mjs";

const timeout = () => ({ signal: AbortSignal.timeout(14000) });
export async function client() {
  const { tauricKey } = await loadSettings(process.env, { paths: resolvePaths() });
  if (!tauricKey) throw Error("no data key");
  return new TauricClient({ apiKey: tauricKey });
}
export async function headlines(api, cut, deliver = () => {}, previous) {
  // Overlap catches delayed indexing. Resume the exact cursor window on the next poll.
  const since = previous?.pending?.length ? previous.cut : (previous?.lastGood ?? previous?.start);
  const start = new Date(
    since ? Math.min(Date.parse(since), Date.parse(cut)) - 300000 : Date.parse(cut) - 86400000,
  ).toISOString();
  const pending = [];
  const deadline = Date.now() + 45000;
  const entries = [],
    gaps = [];
  const queries = [{ impact: "high" }, {}];
  await Promise.all(
    queries.map(async (q) => {
      const lane = q.impact || "latest";
      const back = previous?.pending?.find((x) => x.lane === lane);
      let window = back ?? { start, end: cut },
        after = window.after;
      // Current urgent headlines must arrive before historical recovery.
      if (back) {
        try {
          const latest = await api.news(
            { ...q, start: back.end, end: cut, limit: 25, collapse: "story" },
            timeout(),
          );
          append(latest, cut);
        } catch {
          gaps.push("신규 기사 수집 실패");
        }
      }
      for (let i = 0; i < 16 && Date.now() < deadline; i++) {
        let r;
        try {
          r = await api.news(
            { ...q, start: window.start, end: window.end, limit: 25, collapse: "story", after },
            timeout(),
          );
        } catch {
          gaps.push(q.impact ? "중요 기사 수집 실패" : "최신 기사 수집 실패");
          // An invalid/expired cursor is retried from the beginning, never marked complete.
          pending.push({ lane, start: window.start, end: window.end });
          return;
        }
        append(r, window.end);
        after = r.next_cursor;
        if (!after) {
          if (window.end === cut) return;
          window = { start: window.end, end: cut };
        }
      }
      pending.push({ lane, ...window, after });
      gaps.push(`${q.impact ? "중요" : "최신"} 기사 추가 조회 대기`);
      function append(r, end) {
        const offset = entries.length;
        for (const x of r.data) {
          if (
            !x.title ||
            !(Date.parse(x.article_time) <= Date.parse(cut)) ||
            !(Date.parse(x.available_at) <= Date.parse(end))
          )
            continue;
          entries.push({
            articleId: x.id,
            title: x.title,
            url: x.url,
            time: x.article_time,
            timeKind: x.article_time_kind,
            available: x.available_at,
            publisher: x.publisher,
            source: "feed",
            category: x.annotations?.topics?.[0],
            symbols: unique(
              (x.annotations?.instruments ?? [])
                .filter((s) => s.startsWith("security:"))
                .map((s) => s.split(":").at(-1)),
            ),
          });
        }
        deliver(entries.slice(offset));
      }
    }),
  );
  return {
    start,
    pending,
    gaps,
    entries: [...new Map(entries.map((x) => [x.articleId, x])).values()].sort(
      (a, b) => Date.parse(a.available) - Date.parse(b.available),
    ),
  };
}
export async function equity(api, cut) {
  const data = await api.marketView("/v1/markets/equity/summary", {}, timeout());
  return summarize({ data, seen: new Date().toISOString() }, cut);
}
export function priceAlerts(summary, cut) {
  if (!summary || summary.stale || summary.date !== et(cut).slice(0, 10)) return [];
  return [...summary.indices, ...summary.sectors]
    .filter((x) => Math.abs(x.change) >= (x.group === "index" ? 2 : 4))
    .map((x) => ({
      origin: `price:${summary.date}:${x.key}:${Math.sign(x.change)}`,
      title: `${x.name} ${x.change > 0 ? "급등" : "급락"}`,
      value: x.change,
      level: 2,
      date: summary.date,
      available: cut,
      source: "price",
      category: "가격 변동",
      publisher: "Tauric",
      symbols: [],
    }));
}
export async function earnings(api, cut, symbols) {
  return Promise.all(
    symbols.map(async (symbol) => {
      try {
        const r = await memo(["pulse-calendar", symbol, cut.slice(0, 10)], true, () =>
          api.securityCalendar(symbol, timeout()),
        );
        return {
          symbol,
          day: r.earnings?.earnings_date ?? "",
          eps: r.earnings?.eps_estimate,
          currency: r.earnings?.currency,
        };
      } catch {
        return { symbol, error: true };
      }
    }),
  );
}
