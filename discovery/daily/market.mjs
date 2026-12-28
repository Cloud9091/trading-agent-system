import Yahoo from "yahoo-finance2";

const yahoo = new Yahoo({ suppressNotices: ["yahooSurvey"] });
export const ticker = (s) => /^[A-Z]{1,5}(-[A-Z])?$/.test(s);
export const clean = (s) => s.trim().toUpperCase().replace(".", "-");
const round = (x, n = 1) => (Number.isFinite(x) ? Number(x.toFixed(n)) : null);
const median = (xs) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)];
async function pool(items, size, work) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (queue.length) await work(queue.shift());
    }),
  );
}

// Only sessions that have closed by the cut. Yahoo includes a running session as its last bar.
export function closed(bars, cut) {
  const ny = new Date(cut).toLocaleString("sv-SE", { timeZone: "America/New_York" });
  const [today, time] = ny.split(" ");
  return bars
    .map((b) => ({
      day: b.date.toLocaleDateString("sv-SE", { timeZone: "America/New_York" }),
      close: b.adjclose ?? b.close,
      volume: b.volume,
    }))
    .filter((b) => b.close > 0 && (b.day < today || (b.day === today && time >= "16:15")));
}
export function returns(bars, base = []) {
  const change = (xs, n) => (xs.length > n ? 100 * (xs.at(-1).close / xs.at(-1 - n).close - 1) : NaN);
  const same = base.at(-1)?.day === bars.at(-1)?.day;
  const out = {};
  for (const n of [5, 21, 63]) {
    out[`d${n}`] = round(change(bars, n));
    if (same) out[`d${n}VsSpy`] = round(change(bars, n) - change(base, n));
  }
  const turnover = bars.map((b) => b.close * b.volume);
  out.turnoverRatio =
    bars.length >= 60
      ? round(turnover.slice(-10).reduce((a, b) => a + b, 0) / 10 / median(turnover.slice(-60)), 2)
      : null;
  out.fromHigh = round(100 * (bars.at(-1)?.close / Math.max(...bars.map((b) => b.close)) - 1));
  return out;
}
async function history(symbol, cut) {
  const { quotes } = await yahoo.chart(symbol, {
    period1: new Date(Date.parse(cut) - 370 * 86400000),
    interval: "1d",
  });
  return closed(quotes, cut);
}
const day = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : null);

// Numbers for the named companies. A failure leaves null and never stops the briefing.
export async function facts(symbols, cut) {
  const spy = await history("SPY", cut).catch(() => []);
  const out = {};
  await pool([...new Set(symbols.map(clean).filter(ticker))], 3, async (symbol) => {
    try {
      const bars = await history(symbol, cut);
      if (!bars.length) throw Error("no bars");
      const more = await yahoo
        .quoteSummary(symbol, { modules: ["price", "earningsTrend", "financialData", "calendarEvents"] })
        .catch(() => ({}));
      const year = more.earningsTrend?.trend?.find((t) => t.period === "+1y")?.epsTrend;
      out[symbol] = {
        name: more.price?.longName ?? more.price?.shortName ?? null,
        day: bars.at(-1).day,
        close: round(bars.at(-1).close, 2),
        ...returns(bars, spy),
        capUsdB: round(more.price?.marketCap / 1e9, 2),
        epsNextYear: year?.current ?? null,
        epsNextYear30dAgo: year?.["30daysAgo"] ?? null,
        epsNextYear90dAgo: year?.["90daysAgo"] ?? null,
        targetMean: more.financialData?.targetMeanPrice ?? null,
        cashUsdB: round(more.financialData?.totalCash / 1e9, 2),
        debtUsdB: round(more.financialData?.totalDebt / 1e9, 2),
        freeCashFlowUsdB: round(more.financialData?.freeCashflow / 1e9, 2),
        earningsDay: day(more.calendarEvents?.earnings?.earningsDate?.[0]),
      };
    } catch {
      out[symbol] = null;
    }
  });
  return out;
}
const sectors = "SPY QQQ IWM XLK XLF XLE XLI XLB XLV XLY XLP XLU XLRE XLC".split(" ");
export async function board(cut) {
  const spy = await history("SPY", cut).catch(() => []);
  const rows = [];
  await pool(sectors, 3, async (symbol) => {
    const bars = await history(symbol, cut).catch(() => []);
    if (bars.length) rows.push({ symbol, day: bars.at(-1).day, ...returns(bars, spy) });
  });
  return rows;
}

// Which US companies existed, at what price and expectation. It cannot be rebuilt later.
export async function universe() {
  const names = new Set();
  for (const [file, etf, test] of [
    ["nasdaqlisted", 6, 3],
    ["otherlisted", 4, 6],
  ]) {
    const r = await fetch(`https://www.nasdaqtrader.com/dynamic/SymDir/${file}.txt`, {
      signal: AbortSignal.timeout(30000),
    });
    if (!r.ok) throw Error(`listing ${r.status}`);
    for (const line of (await r.text()).split(/\r?\n/).slice(1)) {
      const x = line.split("|");
      if (
        x[etf] === "N" &&
        x[test] === "N" &&
        !/warrant|right|unit|preferred|notes? due|debenture/i.test(x[1])
      )
        names.add(clean(x[0]));
    }
  }
  const list = [...names].filter(ticker),
    chunks = [],
    rows = [];
  for (let i = 0; i < list.length; i += 150) chunks.push(list.slice(i, i + 150));
  let failed = 0;
  await pool(chunks, 2, async (chunk) => {
    const got = await yahoo.quote(chunk, {}, { validateResult: false }).catch(() => {
      failed++;
      return [];
    });
    for (const q of got)
      if (q.quoteType === "EQUITY" && q.regularMarketPrice > 0)
        rows.push({
          s: q.symbol,
          p: q.regularMarketPrice,
          v: q.averageDailyVolume3Month,
          cap: q.marketCap,
          f50: round(100 * q.fiftyDayAverageChangePercent),
          range: round(q.fiftyTwoWeekHigh / q.fiftyTwoWeekLow, 2),
          eps: q.epsForward ?? null,
        });
  });
  return { listed: list.length, failed, rows };
}
// Five similar companies, fixed when the idea is registered: size, recent trend, yearly range.
export function controls(symbol, rows, skip = []) {
  const me = rows.find((r) => r.s === symbol);
  if (!me?.cap || !me.range) return [];
  const away = (r) =>
    Math.abs(Math.log(r.cap / me.cap)) +
    Math.abs((r.f50 ?? 0) - (me.f50 ?? 0)) / 10 +
    Math.abs(Math.log(r.range / me.range)) * 2;
  return rows
    .filter((r) => r.s !== symbol && !skip.includes(r.s) && r.cap > 0 && r.range > 0 && r.p * r.v > 2e6)
    .map((r) => [away(r), r])
    .sort((a, b) => a[0] - b[0])
    .slice(0, 5)
    .map(([, r]) => ({ symbol: r.s, price: r.p }));
}
