import { readFileSync } from "node:fs";
import { yahooProvider } from "../dist/data/yahoo/provider.js";

// Retired listings must not re-enter live collection through another theme.
const retired = new Set(["IRDM", "SIXG"]);
export const universe = readFileSync(new URL("universe.txt", import.meta.url), "utf8")
  .trim()
  .split(/\r?\n/)
  .filter((x) => x && !x.startsWith("#"))
  .map((line) => {
    const [group, id, name, list] = line.split("|");
    return { group, id, name, members: list.split(/ +/).filter((s) => !retired.has(s.toUpperCase())) };
  })
  .filter(({ id }) => !retired.has(id.toUpperCase()));
export const symbols = [...new Set(["SPY", ...universe.flatMap((x) => [x.id, ...x.members])])];
export function ny(date = new Date()) {
  return date.toLocaleDateString("sv-SE", { timeZone: "America/New_York" });
}
export async function refresh(db, report = () => {}) {
  const { daily } = yahooProvider().capabilities.priceHistory;
  const window = { from: ny(new Date(Date.now() - 420 * 86400000)), to: ny() };
  const batch = new Map();
  const save = db.prepare("INSERT OR REPLACE INTO prices VALUES(?,?,?)");
  const queue = [...symbols],
    failed = [];
  async function worker() {
    while (queue.length) {
      const s = queue.shift();
      try {
        const { bars } = await daily(s, window);
        if (
          !bars.length ||
          bars.at(-1).date <
            (db.prepare("SELECT max(day) AS day FROM prices WHERE symbol=?").get(s).day ?? "")
        )
          throw Error("no bars");
        batch.set(s, bars);
      } catch (e) {
        failed.push(s);
        if (failed.length < 4) console.error(s, e.message);
      }
      if (failed.length >= 12 && !batch.size) queue.length = 0;
      await new Promise((r) => setTimeout(r, 220));
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  report({ total: symbols.length, received: batch.size, failed });
  console.log("Yahoo", symbols.length, "failed", failed);
  if (
    !batch.has("SPY") ||
    failed.some((id) => universe.some((x) => x.group === "sector" && x.id === id)) ||
    failed.length > symbols.length * 0.1
  )
    throw Error("Insufficient market coverage");

  db.exec("BEGIN IMMEDIATE");
  try {
    const clear = db.prepare("DELETE FROM prices WHERE symbol=? AND day>=?");
    for (const [s, bars] of batch) {
      clear.run(s, window.from);
      for (const b of bars) if (b.close > 0) save.run(s, b.date, b.close);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
