import { setTimeout as wait } from "node:timers/promises";
import { calendars, failure } from "../scripts/toss/calendar.mjs";
import { batchReader } from "../scripts/toss/vault.mjs";
import { symbols } from "./prices.mjs";

// Yahoo stores adjusted closes. Compare only the latest completed session,
// never splice historical prices or compare after-hours quotes with regular closes.
export async function audit(
  db,
  failed = [],
  read = batchReader(),
  cut = new Date().toISOString(),
  list = symbols,
  delay = wait,
) {
  const calendar = await calendars(cut, read);
  const us = calendar.US;
  const out = { cut, calendar, total: list.length, checked: 0, issues: [], thresholdPct: 0.1 };
  if (us.error) return { ...out, error: us.error };
  const date = us.closed || Date.parse(cut) < us.close ? us.previous : us.date;
  out.date = date;
  const bad = new Set(failed);
  const find = db.prepare("SELECT close FROM prices WHERE symbol=? AND day=?");
  const issue = (symbol, reason, diff) => out.issues.push({ symbol, reason, diff });
  try {
    const master = new Map();
    for (let i = 0; i < list.length; i += 200) {
      for (const x of await read("stocks", ...list.slice(i, i + 200))) master.set(x.symbol, x);
    }
    const deadline = Date.now() + 90000;
    for (const symbol of list) {
      if (Date.now() > deadline) return { ...out, error: "검증 시간 초과" };
      const stock = master.get(symbol);
      const price = bad.has(symbol) ? null : find.get(symbol, date)?.close;
      if (!stock) {
        issue(symbol, price ? "토스 종목 미조회" : "양쪽 미조회 · 티커 확인");
        continue;
      }
      if (stock.status !== "ACTIVE" || stock.currency !== "USD") {
        issue(symbol, "상장 상태 또는 통화 확인");
        continue;
      }
      await delay(100);
      let rows;
      try {
        rows = await read("daily", symbol);
      } catch (e) {
        if (e.status === 404 || e.status === 400) {
          issue(symbol, "토스 일봉 미조회");
          continue;
        }
        throw e;
      }
      const row = rows.find((r) => r.timestamp?.slice(0, 10) === date);
      const close = Number(row?.closePrice);
      if (!Number.isFinite(close) || close <= 0 || row.currency !== "USD") {
        issue(symbol, price ? "토스 종가 누락·지연" : "양쪽 종가 누락");
        continue;
      }
      if (!(price > 0)) {
        issue(symbol, "Yahoo 수집 실패·지연 · 토스 종가 확인");
        continue;
      }
      const diff = Math.abs(close / price - 1) * 100;
      out.checked++;
      if (diff > out.thresholdPct) issue(symbol, "종가 차이 · 조정 기준 확인", +diff.toFixed(4));
    }
  } catch (e) {
    out.error = failure(e);
  }
  return out;
}
