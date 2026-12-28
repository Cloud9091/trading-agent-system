// Exploratory check after seeing the misses. Not part of A–D scoring.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const file = new URL("../../evaluation/g15-toss/adjacent.json", import.meta.url);
const probes = { FORM: ["169"], VRT: ["93", "67", "17", "87"], RXRX: ["35", "779"], ASTS: ["81"] };
if (process.argv.includes("--fetch") && !existsSync(file)) {
  const { vault } = await import("../../../scripts/toss/vault.mjs");
  const t = vault("token");
  if (!(t?.expires > Date.now() + 120000)) throw Error("expired");
  const get = async (path) => {
    await new Promise((r) => setTimeout(r, 900));
    const r = await fetch("https://openapi.tossinvest.com/api/v1/" + path, {
      redirect: "error",
      headers: { Authorization: "Bearer " + t.access },
      signal: AbortSignal.timeout(13000),
    });
    if (!r.ok) throw Error(String(r.status));
    return (await r.json()).result;
  };
  const info = (await get("stocks?symbols=" + Object.keys(probes).join(","))).map(
    ({ symbol, status, securityType }) => ({ symbol, status, securityType }),
  );
  const rows = [];
  for (const [symbol, ids] of Object.entries(probes))
    for (const id of ids) {
      const result = await get("sectors/" + id + "/stocks?marketCountry=US");
      rows.push({
        symbol,
        id,
        found: result.stocks.some((x) => x.symbol === symbol),
        size: result.stocks.length,
      });
    }
  writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), info, rows }), {
    mode: 0o600,
    flag: "wx",
  });
}
console.log(readFileSync(file, "utf8"));
