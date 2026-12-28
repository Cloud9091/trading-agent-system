// Research follow-up only. No new model calls. ETF and controls use the very same sessions.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import Yahoo from "yahoo-finance2";
import { symbols, unique } from "./readers/g16.mjs";

const file = new URL("../evaluation/research-dashboard/closes.json", import.meta.url);
const ny = (t) => new Date(t).toLocaleString("sv-SE", { timeZone: "America/New_York" });
const outcome = (bars, symbol, a, b) => {
  const start = bars[symbol]?.[a],
    end = bars[symbol]?.[b];
  return start > 0 && end > 0 ? 100 * (end / start - 1) : null;
};
const signed = (n, unit) => (n == null ? "자료 부족" : (n > 0 ? "+" : "") + n.toFixed(1) + unit);
export function evaluate(leads, bars) {
  const calendar = Object.keys(bars.SPY ?? {}).sort();
  const rows = [];
  for (const x of leads) {
    const registration = ny(x.at);
    // The ten planned NY session dates have a regular 16:00 close.
    const days = calendar.filter(
      (day) =>
        day > registration.slice(0, 10) ||
        (day === registration.slice(0, 10) && registration.slice(11, 16) < "16:00"),
    );
    for (const n of [21, 63]) {
      if (days.length <= n) continue;
      const a = days[0],
        b = days[n],
        stock = outcome(bars, x.symbol, a, b),
        spy = outcome(bars, "SPY", a, b);
      const peers = x.controls.map((s) => outcome(bars, s, a, b)).filter(Number.isFinite);
      rows.push([
        x.symbol,
        n + "일",
        signed(stock, "%"),
        signed(stock == null || spy == null ? null : stock - spy, "%p"),
        signed(
          stock == null || peers.length !== 5 ? null : stock - peers.reduce((s, v) => s + v, 0) / 5,
          "%p",
        ),
      ]);
    }
  }
  return rows;
}
export async function followup(rounds, online, now = Date.now()) {
  const all = rounds
    .filter((r) => r.official)
    .flatMap((r) => r.leads)
    .filter((x) => x.lane !== "again");
  const leads = symbols(all).map((s) => all.find((x) => x.symbol === s));
  if (!leads.length || now - Date.parse(leads[0].at) < 21 * 86400000) return [];
  const cache = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { bars: {} };
  const today = ny(now).slice(0, 10);
  // Refresh once per NY date after the close (or early next morning).
  const key =
    ny(now).slice(11, 16) >= "16:20"
      ? today
      : new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
  if (online && cache.key !== key && now - Date.parse(leads.at(-1).at) < 140 * 86400000) {
    const yahoo = new Yahoo({ suppressNotices: ["yahooSurvey"] });
    const names = unique(["SPY", ...leads.flatMap((x) => [x.symbol, ...x.controls])]);
    const refresh = async () => {
      while (names.length) {
        const symbol = names.shift();
        try {
          const data = await yahoo.chart(symbol, {
            period1: new Date(Date.parse(leads[0].at) - 86400000),
            interval: "1d",
          });
          const bars = {};
          for (const row of data.quotes) {
            const day = ny(row.date).slice(0, 10);
            if (day <= key && row.adjclose > 0) bars[day] = row.adjclose;
          }
          if (Object.keys(bars).length) cache.bars[symbol] = bars;
        } catch {
          /* retain last complete series */
        }
      }
    };
    await Promise.all([refresh(), refresh()]);
    cache.key = key;
    const temp = new URL("closes-" + process.pid + ".tmp", file);
    writeFileSync(temp, JSON.stringify(cache), { mode: 0o600 });
    renameSync(temp, file);
  }
  return evaluate(leads, cache.bars);
}
