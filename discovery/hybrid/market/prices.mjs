import { loadSettings, resolvePaths } from "../../../dist/config/index.js";
import { TauricClient } from "../../../dist/data/tauric/client.js";
import { memo } from "../store.mjs";
export const et = (stamp) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(stamp));
export const ticker = (s) => /^[A-Z]{1,5}(?:[.-][A-Z])?$/.test(s);
export const unique = (list) => [...new Set(list.filter(ticker))];
export function summarize({ data, seen }, cut) {
  const date = data.breadth.session_date;
  if (!date || date > et(cut).slice(0, 10)) return null;
  const entries = data.data
    .filter(
      (x) =>
        x.session_date === date &&
        x.change?.to_period?.end === date &&
        Number.isFinite(x.change.percent) &&
        (!x.price_time || Date.parse(x.price_time) <= Date.parse(cut)),
    )
    .map((x) => ({
      key: x.instrument.key.split(":").at(-1),
      name: x.sector_key ?? x.instrument.name,
      group: x.group,
      change: x.change.percent,
      stale: x.stale,
    }));
  const sectors = entries.filter((x) => x.group === "sector").sort((a, b) => b.change - a.change);
  const indices = entries.filter((x) => x.group === "index");
  return {
    date,
    seen,
    sectors,
    indices,
    positive: sectors.filter((s) => s.change > 0).length,
    stale: data.freshness.stale || entries.some((x) => x.stale),
  };
}
export async function prices(symbols, cut, online) {
  const day = cut.slice(0, 10);
  let client;
  async function request() {
    if (!client) {
      const config = await loadSettings(process.env, { paths: resolvePaths() });
      if (!config.tauricKey) throw Error("no data key");
      client = new TauricClient({ apiKey: config.tauricKey });
    }
    return client;
  }
  const summary = await memo(["equity-summary", day], online, async () => ({
    data: await (await request()).marketView(
      "/v1/markets/equity/summary",
      {},
      { signal: AbortSignal.timeout(16000) },
    ),
    seen: new Date().toISOString(),
  }))
    .then((r) => summarize(r, cut))
    .catch(() => null);
  const series = {};
  for (const symbol of unique(symbols).slice(0, 10)) {
    series[symbol] = await memo(["market-close", cut, symbol], online, async () => {
      const r = await (await request()).history(
        symbol,
        { interval: "1d", limit: 16, end: et(cut).slice(0, 10) },
        { signal: AbortSignal.timeout(16000) },
      );
      const bars = r.data
        .filter(
          (x) =>
            x.session_complete &&
            (x.date < et(cut).slice(0, 10) ||
              (x.date === et(cut).slice(0, 10) && et(cut).slice(11) >= "16:00")) &&
            Number.isFinite(x.close) &&
            x.close > 0,
        )
        .map(({ date, close, status }) => ({ date, close, status }));
      return { basis: r.price_basis, bars, seen: new Date().toISOString() };
    }).catch(() => null);
  }
  return { summary, series };
}
// A full-session observation only. An intraday move cannot be isolated from daily bars.
export function move({ series }, symbol, benchmark, event, offset = 0) {
  const data = series[symbol],
    base = series[benchmark];
  if (!data?.bars.length) return null;
  const afterHours = event.time && et(event.time).slice(11) >= "16:00";
  const first = data.bars.findIndex((b) => (afterHours ? b.date > event.date : b.date >= event.date));
  const i = first + offset;
  if (first < 1 || i >= data.bars.length) return null;
  const [a, b] = [data.bars[first - 1], data.bars[i]];
  const change = 100 * (b.close / a.close - 1);
  const find = (date) => base?.bars.find((x) => x.date === date)?.close;
  const start = find(a.date),
    end = find(b.date);
  const relative =
    symbol !== benchmark && start && end && data.basis === base.basis
      ? change - 100 * (end / start - 1)
      : null;
  return {
    symbol,
    from: a.date,
    to: b.date,
    change,
    relative,
    settled: a.status === "settled" && b.status === "settled",
  };
}
