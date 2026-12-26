import { setTimeout as delay } from "node:timers/promises";
import { universe } from "../../../radar/prices.mjs";
import { et, ticker } from "../market/prices.mjs";

// NYSE core session (https://www.nyse.com/trade/hours-calendars). Unknown years are not scheduled.
const holidays = new Set(
  (
    "2026-01-01 2026-01-19 2026-02-16 2026-04-03 2026-05-25 2026-06-19 2026-07-03 2026-09-07 2026-11-26 2026-12-25 " +
    "2027-01-01 2027-01-18 2027-02-15 2027-03-26 2027-05-31 2027-06-18 2027-07-05 2027-09-06 2027-11-25 2027-12-24 " +
    "2028-01-17 2028-02-21 2028-04-14 2028-05-29 2028-06-19 2028-07-04 2028-09-04 2028-11-23 2028-12-25"
  ).split(" "),
);
export function close(day) {
  if (!/^202[6-8]-/.test(day)) return null;
  if ([0, 6].includes(new Date(day).getUTCDay()) || holidays.has(day)) return 0;
  return ["2026-11-27", "2026-12-24", "2027-11-26", "2028-07-03", "2028-11-24"].includes(day) ? 780 : 960;
}
export function session(cut) {
  const [day, hm] = et(cut).split(" "),
    minute = +hm.slice(0, 2) * 60 + Number(hm.slice(3, 5)),
    end = close(day);
  return { day, minute, end };
}
export function settled(cut) {
  let { day, minute, end } = session(cut);
  if (end === null) return null;
  if (end && minute >= end + 20) return day;
  for (let i = 0; i < 10; i++) {
    day = new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10);
    if (close(day)) return day;
  }
  return null;
}
export const indices = ["SPY", "QQQ", "RSP", "IWM", "HYG", "IEF", "TLT", "VIX", "VIX3M"];
export const universeNames = [...new Set(universe.flatMap((g) => g.members))].filter(ticker);
export function series(db, symbol, day) {
  return db
    .all("SELECT body FROM swing_tape WHERE symbol=? AND day<=? ORDER BY day", symbol, day)
    .map((x) => JSON.parse(x.body));
}
async function bars(s, day) {
  const vol = ["VIX", "VIX3M"].includes(s);
  if (!ticker(s) && !vol) throw Error("symbol");
  const end = Date.parse(day) / 1000 + 86400;
  const url = vol
    ? `https://cdn-api.cboe.com/api/global/us_indices/daily_prices/${s}_History.csv`
    : "https://query1.finance.yahoo.com/v8/finance/chart/" +
      s.replace(".", "-") +
      "?interval=1d&period1=" +
      (end - 540 * 86400) +
      "&period2=" +
      end;
  const r = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0" },
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw Error(String(r.status));
  if (vol)
    return (await r.text())
      .trim()
      .split("\n")
      .slice(-370)
      .map((row) => {
        const [d, , , , price] = row.split(","),
          [m, k, y] = d.split("/");
        return { day: `${y}-${m}-${k}`, close: +price };
      });
  const x = (await r.json()).chart.result[0],
    q = x.indicators.quote[0],
    adj = x.indicators.adjclose[0].adjclose;
  if (x.meta.symbol !== s.replace(".", "-") || x.meta.currency !== "USD") throw Error("instrument");
  return x.timestamp.map((t, i) => ({
    day: et(t * 1000).slice(0, 10),
    close: adj[i],
    open: (q.open[i] * adj[i]) / q.close[i],
    turnover: q.volume[i] * q.close[i],
  }));
}
export async function refresh(db, cut, extra = [], wide = false, load = bars) {
  const day = settled(cut);
  if (!day) throw Error("calendar unavailable");
  const set = [...new Set([...indices, ...extra.filter(ticker), ...(wide ? universeNames : [])])];
  let failed = [],
    loaded = 0,
    stop = false;
  for (const s of set) {
    if (db.get("SELECT 1 FROM swing_tape WHERE symbol=? AND day=?", s, day)) continue;
    try {
      const rows = (await load(s, day)).filter(
        (x) => x.day <= day && x.close > 0 && Number.isFinite(x.close),
      );
      if (!rows.length) throw Error("no bars");
      db.tx(() => {
        for (const x of rows)
          db.run("INSERT OR REPLACE INTO swing_tape VALUES(?,?,?)", s, x.day, JSON.stringify(x));
      });
      loaded++;
      if (!rows.some((b) => b.day === day)) failed.push(s);
    } catch (e) {
      failed.push(s);
      if (e.message === "429" || (failed.length >= 5 && !loaded)) {
        stop = true;
        break;
      }
    }
    if (load === bars) await delay(500);
  }
  return { day, loaded, failed, stop };
}
