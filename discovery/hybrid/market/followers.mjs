import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { universe } from "../../../radar/prices.mjs";
import { yahooProvider } from "../../../dist/data/yahoo/provider.js";
import { radar } from "../experts/follow.mjs";
import { folder } from "../runtime/paths.mjs";
import { memo } from "../store.mjs";
import { et, unique } from "./prices.mjs";

const windows = [5, 21, 63];
const change = (x, a, b) => (x?.[a] > 0 && x?.[b] > 0 ? 100 * (x[b] / x[a] - 1) : null);
const avg = (xs) => (xs.length ? xs.reduce((n, x) => n + x, 0) / xs.length : null);
const rounded = (x) => (Number.isFinite(x) ? Number(x.toFixed(2)) : null);
export function relative(prices, cut, symbol, leader, peers = []) {
  const date = et(cut).slice(0, 10);
  const days = Object.keys(prices.SPY ?? {})
    .filter((d) => d < date || (d === date && et(cut).slice(11) >= "16:00"))
    .sort();
  const end = days.at(-1);
  const data = { end: end ?? null };
  for (const n of windows) {
    const start = days.at(-n - 1);
    const get = (s) => (start ? change(prices[s], start, end) : null);
    const own = get(symbol);
    const compare = (base) => (own !== null && base !== null ? rounded(own - base) : null);
    const others = [...new Set(peers)].filter((s) => s !== symbol);
    const values = others.map(get).filter(Number.isFinite);
    data[n] = {
      start: start ?? null,
      ret: rounded(own),
      spy: compare(get("SPY")),
      leader: leader !== symbol ? compare(get(leader)) : null,
      group: compare(avg(values)),
      valid: values.length,
      total: others.length,
    };
  }
  return data;
}
export function followers(prices, cut, groups = universe) {
  const list = [];
  for (const g of groups.filter((x) => x.group === "theme")) {
    const members = g.members
      .map((s) => ({ s, ...relative(prices, cut, s, null, g.members) }))
      .filter((x) => x[21].spy !== null)
      .sort((a, b) => b[21].spy - a[21].spy || a.s.localeCompare(b.s));
    if (members.length < 2 || members[0][21].spy <= 0) continue;
    const first = members[0],
      lag = members.slice(1).find((x) => x[21].group < 0 && x[5].spy > 0) ?? members.at(-1);
    list.push({
      theme: g.name,
      leader: first.s,
      lead21: first[21].spy,
      follower: lag.s,
      vsPeers21: lag[21].group,
      vsSpy5: lag[5].spy,
      day: first.end,
    });
  }
  return list.sort((a, b) => b.lead21 - a.lead21);
}
export function snapshot(cut) {
  const read = (name) => readFileSync(new URL("inputs/" + name, folder));
  const meta = JSON.parse(read("observation.json"));
  if (Date.parse(meta.received) > Date.parse(cut)) throw Error("input arrived after cut");
  for (const [name, digest] of Object.entries(meta.files)) {
    if (
      !["articles.jsonl", "radar.db"].includes(name) ||
      createHash("sha256").update(read(name)).digest("hex") !== digest
    )
      throw Error("input changed");
  }
  const prices = radar();
  const articles = read("articles.jsonl")
    .toString()
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((x) => JSON.parse(x))
    .filter(
      (x) =>
        [x.time, x.available, x.observed].every((t) => Date.parse(t) <= Date.parse(cut)) &&
        !/\/\/(www\.)?(x|twitter|threads|blog\.naver)\./i.test(x.url),
    );
  const routes = followers(prices, cut);
  return { meta, prices, articles, routes, groups: universe };
}
export async function expandPrices(input, companies, cut) {
  const { prices } = input;
  const to = et(cut).slice(0, 10),
    from = new Date(Date.parse(cut) - 134 * 86400000).toISOString().slice(0, 10);
  const symbols = unique(companies.flatMap((x) => [x.symbol, x.leader])).slice(0, 24);
  const get = yahooProvider().capabilities.priceHistory.daily;
  const seen = {};
  for (const symbol of symbols) {
    const result = await memo(
      ["adjusted", cut, symbol],
      process.env.DISCOVERY_LAB !== "observed",
      async () => {
        const d = await get(symbol, { from, to }, { signal: AbortSignal.timeout(12000) });
        if (d.price_basis !== "split_dividend_adjusted") throw Error("different basis");
        return {
          at: new Date().toISOString(),
          bars: d.bars
            .filter((b) => b.close > 0 && b.date <= to && (b.date < to || et(cut).slice(11) >= "16:00"))
            .map(({ date, close, volume, revision }) => ({ date, close, volume, revision })),
        };
      },
    ).catch(() => null);
    if (result?.bars.length) {
      prices[symbol] = {
        ...prices[symbol],
        ...Object.fromEntries(result.bars.map((b) => [b.date, b.close])),
      };
      const v = result.bars.slice(-5);
      seen[symbol] = {
        at: result.at,
        last: v.at(-1).date,
        revision: v.at(-1).revision,
        dollarVolume5:
          v.length === 5 && v.every((b) => b.volume > 0)
            ? Math.round(avg(v.map((b) => b.volume * b.close)))
            : null,
      };
    }
  }
  return seen;
}
