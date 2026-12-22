import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { yahooProvider } from "../../dist/data/yahoo/provider.js";
import { universe } from "../prices.mjs";
import { state } from "../store.mjs";
export const sectors = universe.filter((x) => x.group === "sector");
export const factors = ["UUP", "USO", "CPER", "HYG", "IEF", "RSP"];
export const sample = [...new Set(["SPY", ...sectors.flatMap((r) => [r.id, ...r.members]), ...factors])];
export const folder = state + "research-v3/";
export async function download(ids, from, to, accept) {
  const queue = [...ids],
    failed = [];
  const { daily } = yahooProvider().capabilities.priceHistory;
  async function worker() {
    while (queue.length) {
      const id = queue.shift();
      try {
        const { bars } = await daily(id, { from, to }, { signal: AbortSignal.timeout(20000) });
        const series = Object.fromEntries(bars.filter((x) => x.close > 0).map((x) => [x.date, x.close]));
        if (!Object.keys(series).length) throw Error("empty");
        accept(id, series);
      } catch (e) {
        failed.push(id);
        console.warn(id, e.message.slice(0, 100));
      }
      await new Promise((r) => setTimeout(r, 350));
    }
  }
  await Promise.all([worker(), worker()]);
  return failed;
}
if (import.meta.main) {
  mkdirSync(folder, { recursive: true });
  const failed = await download(
    sample.filter((id) => !existsSync(folder + id + ".json")),
    "2018-01-01",
    "2026-12-21",
    (id, series) => {
      const path = folder + id + ".json";
      writeFileSync(
        path + ".tmp",
        JSON.stringify({ source: "Yahoo", retrieved: new Date().toISOString(), series }),
      );
      renameSync(path + ".tmp", path);
      console.log(id, Object.keys(series).length);
    },
  );
  console.log("missing", failed);
}
