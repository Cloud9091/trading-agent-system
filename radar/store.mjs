import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
export const state = fileURLToPath(new URL("state/", import.meta.url));
export function open(file = `${state}radar.db`) {
  mkdirSync(state, { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS prices(symbol TEXT,day TEXT,close REAL,PRIMARY KEY(symbol,day));
 CREATE TABLE IF NOT EXISTS records(profile TEXT,layer TEXT,period TEXT,issued TEXT,body TEXT,PRIMARY KEY(profile,layer,period));`);
  return db;
}
export function history(db, profile, layer) {
  return db
    .prepare(
      "SELECT period,issued,body FROM records WHERE profile=? AND layer=? ORDER BY issued DESC,period DESC",
    )
    .all(profile, layer)
    .map((x) => ({ ...JSON.parse(x.body), period: x.period, issued: x.issued }));
}
export function record(db, profile, layer, period, body, issued = new Date().toISOString()) {
  return db
    .prepare("INSERT OR IGNORE INTO records VALUES(?,?,?,?,?)")
    .run(profile, layer, period, issued, JSON.stringify(body)).changes;
}
export function market(db) {
  const prices = {};
  for (const { day, symbol, close } of db.prepare("SELECT * FROM prices ORDER BY day").iterate()) {
    prices[symbol] ??= {};
    prices[symbol][day] = close;
  }
  const dates = Object.keys(prices.SPY ?? {});
  if (dates.length < 253) throw Error("SPY 일봉 부족. 먼저 update 실행");
  return { dates, prices, provisional: dates.at(-1), date: dates.at(-1) };
}
