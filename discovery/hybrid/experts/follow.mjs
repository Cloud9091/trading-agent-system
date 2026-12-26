import { radarURL } from "../runtime/paths.mjs";
import { DatabaseSync } from "node:sqlite";
import { yahooProvider } from "../../../dist/data/yahoo/provider.js";
import { universe } from "../../../radar/prices.mjs";
import { firstLead } from "../../../specs/investing/policy.ts";
import { checkCompany } from "../finance.mjs";
import { client, earnings } from "../market/live.mjs";
import { et, ticker } from "../market/prices.mjs";
import { hash } from "../store.mjs";
import { latestRound, recall, remember } from "./db.mjs";

import { expertVersion } from "../memory/cases.mjs";
export function register(db, round, groups = universe) {
  return db.tx(() => registerRound(db, round, groups));
}
function registerRound(db, round, groups) {
  const seen = new Set();
  const arms = {
    independent: round.input.independent?.ideas,
    augmented: round.input.withPosts?.ideas,
    combined: round.answer.paths,
  };
  for (const [kind, paths] of Object.entries(arms)) {
    const arm = kind === "independent" ? (round.input.paired ? "blind" : "independent") : kind;
    const saved = db.get(
      "SELECT issued FROM expert_rounds WHERE kind=? AND cut=? ORDER BY issued LIMIT 1",
      arm,
      round.cut,
    );
    for (const x of paths ?? []) {
      const symbols = [...new Set((x.symbols ?? []).filter(ticker))].sort();
      const candidates = groups.filter(
        (g) => g.group === "theme" && symbols.some((s) => g.members.includes(s)),
      );
      const proxy = candidates.length === 1 ? candidates[0].id : null;
      const key = hash([kind, x.path ?? [x.sector, x.event, x.chain], symbols]);
      const issued = saved?.issued ?? round.issued;
      const marker =
        "arm/" + hash([kind, round.id, key, x.catalyst, x.invalid, x.change, x.rotation, x.growth, x.chain]);
      if (db.run("INSERT OR IGNORE INTO case_imports VALUES(?)", marker).changes)
        expertVersion(db, kind, x, symbols, issued, key);
      if (x.change === "기각" || seen.has(key)) continue;
      seen.add(key);
      const body = {
        kind,
        round: round.id,
        path: x.path,
        sector: x.sector || x.lead,
        chain: x.chain,
        proxy,
        groups,
        symbols,
        invalid: x.invalid,
        catalyst: x.catalyst,
      };
      db.run(
        "INSERT OR IGNORE INTO expert_cases VALUES(?,?,?)",
        key,
        saved?.issued ?? round.issued,
        JSON.stringify(body),
      );
      db.run("INSERT OR IGNORE INTO case_imports VALUES(?)", "expert/" + key);
    }
  }
}
const change = (series, a, b) =>
  series?.[a] > 0 && series?.[b] > 0 ? 100 * (series[b] / series[a] - 1) : null;
export function judge(groups, proxy, prices, issued) {
  if (!proxy) return "비교군 미지정";
  const days = Object.keys(prices.SPY ?? {}).sort();
  const start = days.findIndex(
    (d) => d > et(issued).slice(0, 10) || (d === et(issued).slice(0, 10) && et(issued).slice(11) < "09:30"),
  );
  if (start === -1) return "만기 전";
  if (start < 21) return "과거 시세 부족";
  const peers = groups.filter((g) => g.group === "theme");
  if (peers.length < 10 || !peers.some((g) => g.id === proxy)) return "비교군 부족";
  const flags = [];
  for (let i = start - 1; i < Math.min(start + 6, days.length); i++) {
    const a = days[i - 20],
      b = days[i];
    const scores = peers.map((g) => {
      const returns = g.members.map((s) => change(prices[s], a, b));
      return {
        id: g.id,
        value: returns.some((r) => r === null) ? null : returns.reduce((m, n) => m + n, 0) / returns.length,
      };
    });
    if (scores.some((r) => r.value === null)) return "시세 미확인";
    scores.sort((x, y) => y.value - x.value || x.id.localeCompare(y.id));
    const leader = scores
      .slice(0, Math.floor(peers.length / 5))
      .some((g) => g.id === proxy && g.value > change(prices.SPY, a, b));
    if (i === start - 1) {
      if (leader) return "기존 주도";
      continue;
    }
    flags.push(leader);
    const result = firstLead(flags)[0];
    if (result !== "pending")
      return { confirmed: "진입 유지", temporary: "일시 진입", miss: "미진입" }[result];
  }
  return "만기 전";
}
export function outcomes(symbols, prices, issued) {
  const days = Object.keys(prices.SPY ?? {})
    .sort()
    .filter(
      (d) => d > et(issued).slice(0, 10) || (d === et(issued).slice(0, 10) && et(issued).slice(11) < "09:30"),
    );
  return [21, 42, 63, 126, 252].map((day) => {
    if (days.length <= day) return { day, status: "만기 전" };
    const values = symbols.map((s) => change(prices[s], days[0], days[day]));
    if (!values.length || values.includes(null)) return { day, status: "미확인" };
    const ret = values.reduce((l, r) => l + r, 0) / values.length;
    return { day, ret, excess: ret - change(prices.SPY, days[0], days[day]), status: "관찰" };
  });
}
export function radar() {
  let conn;
  const prices = {};
  try {
    conn = new DatabaseSync(radarURL, { readOnly: true });
    for (const r of conn
      .prepare(
        "SELECT * FROM prices WHERE day >= date((SELECT max(day) FROM prices),'-500 days') ORDER BY day",
      )
      .iterate()) {
      prices[r.symbol] ??= {};
      prices[r.symbol][r.day] = r.close;
    }
  } catch {
  } finally {
    conn?.close();
  }
  return prices;
}
export async function refresh(
  db,
  now = new Date().toISOString(),
  getBars = yahooProvider().capabilities.priceHistory.daily,
  market = radar(),
) {
  const r = latestRound(db);
  if (!r) return;
  register(db, r);
  const day = et(now).slice(0, 10);
  const cases = db
    .all("SELECT * FROM expert_cases ORDER BY created DESC")
    .map((x) => ({ ...x, ...JSON.parse(x.body) }));
  const active = cases.filter((x) => Date.parse(now) - Date.parse(x.created) < 430 * 86400000);
  const ids = [...new Set(["SPY", ...active.flatMap((x) => x.symbols)])];
  const dayKey = day + (et(now).slice(11) >= "16:00" ? "-close-" : "-am-") + r.id;
  if (recall(db, "marked") === dayKey) return;
  const prices = {};
  const to = day,
    from = new Date(Date.parse(now) - 470 * 86400000).toISOString().slice(0, 10);
  const quotes = {};
  const queue = ids.slice();
  async function worker() {
    while (queue.length) {
      const sym = queue.shift();
      try {
        const data = await getBars(sym, { from, to }, { signal: AbortSignal.timeout(16000) });
        if (data.price_basis !== "split_dividend_adjusted") continue;
        const bars = data.bars.filter((b) => b.date <= to && b.close > 0);
        prices[sym] = Object.fromEntries(
          bars.filter((b) => b.revision === "final").map((b) => [b.date, b.close]),
        );
        const b = bars.at(-1);
        if (b)
          quotes[sym] = {
            date: b.date,
            volume: b.volume,
            close: b.close,
            revision: b.revision,
            change20: bars.length > 20 ? 100 * (b.close / bars.at(-21).close - 1) : null,
          };
      } catch {}
    }
  }
  await Promise.all([worker(), worker()]);
  const targets = [...new Set(r.answer.paths.flatMap((x) => x.symbols))].slice(0, 8);
  const api = await client().catch(() => null);
  const events = api ? await earnings(api, now, targets) : [];
  const firms = api
    ? await Promise.all(targets.map((symbol) => checkCompany({ symbol }, now.slice(0, 10), true)))
    : [];
  const proxyPrices = { ...market };
  // The latest Radar close is provisional.
  const last = Object.keys(market.SPY ?? {})
    .sort()
    .at(-1);
  proxyPrices.SPY = Object.fromEntries(
    Object.entries(market.SPY ?? {}).filter(([d]) => d < last && d <= day),
  );
  const scores = active.map((x) => ({
    id: x.id,
    kind: x.kind,
    sector: x.sector,
    proxy: x.proxy,
    symbols: x.symbols,
    lead: judge(x.groups, x.proxy, proxyPrices, x.created),
    returns: outcomes(x.symbols, prices, x.created),
  }));
  const shock = JSON.parse(recall(db, "risk") || "{}").shock;
  let stability;
  if (shock) {
    const after = Object.keys(prices.SPY ?? {})
      .sort()
      .filter((d) => d >= et(shock).slice(0, 10));
    const date = after.at(-1),
      prev = after.at(-2);
    if (prev) {
      const lowHeld = ids.every(
        (sym) =>
          after.every((d) => prices[sym]?.[d] > 0) &&
          prices[sym][date] >= Math.min(...after.slice(0, -1).map((d) => prices[sym][d])),
      );
      const returns = universe
        .filter((g) => g.group === "sector")
        .map((g) => change(market[g.id], prev, date));
      stability = {
        date,
        prev,
        lowHeld,
        breadth: returns.filter((x) => x > 0).length,
        complete: returns.length >= 10 && !returns.includes(null),
      };
    }
  }
  const mark = {
    stability,
    round: r.id,
    at: now,
    quotes,
    firms,
    events,
    scores,
    missing: ids.filter((s) => !quotes[s]),
  };
  db.run("INSERT OR REPLACE INTO expert_follow VALUES(?,?,?)", dayKey, day, JSON.stringify(mark));
  if (!mark.missing.length) remember(db, "marked", dayKey);
  return mark;
}
export function lastMark(db) {
  const m = db.get("SELECT body FROM expert_follow ORDER BY day DESC,rowid DESC LIMIT 1");
  return m && JSON.parse(m.body);
}
