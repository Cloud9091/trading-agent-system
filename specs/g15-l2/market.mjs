import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { cachedMarketReader } from "../../scripts/toss/vault.mjs";

const dir = new URL("../../evaluation/g15-l2/", import.meta.url);
process.chdir(fileURLToPath(dir));
process.umask(0o077);
const live = process.argv.includes("--live");
let reader;
async function get(...args) {
  const file = "toss-" + createHash("sha256").update(JSON.stringify(args)).digest("hex") + ".json";
  if (!existsSync(file)) {
    if (!live) throw Error("missing snapshot");
    // Same cached-only bridge as the prior API probe. Isolated from all app paths.
    reader ??= cachedMarketReader((await import("../../../scripts/toss/vault.mjs")).vault);
    await wait(900);
    const data = await reader(...args);
    writeFileSync(file, JSON.stringify({ data, at: new Date().toISOString() }), { flag: "wx" });
  }
  return JSON.parse(readFileSync(file));
}
const catalog = await get("sectors");
console.log("catalog", catalog.data.length, catalog.at);
if (process.argv.includes("--catalog")) process.exit();
const { collectSnapshot } = await import("../../discovery/hybrid/market/catalog.mjs");
const routes = JSON.parse(readFileSync("resolved.json"));
const snapshot = await collectSnapshot(
  catalog,
  routes.flatMap((x) => x.branches),
  get,
);
console.log(
  snapshot.units.map((x) => [x.name, x.members.length]),
  snapshot.gaps,
  snapshot.at,
);
if (!existsSync("snapshot.json")) writeFileSync("snapshot.json", JSON.stringify(snapshot), { flag: "wx" });
