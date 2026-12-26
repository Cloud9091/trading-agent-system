// Bounded, point-in-time SEC statement samples via the existing read-only provider.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { loadSettings, resolvePaths } from "../../dist/config/index.js";
import { TauricClient } from "../../dist/data/tauric/client.js";

const settings = await loadSettings(process.env, { paths: resolvePaths() });
if (!settings.tauricKey) throw Error("Tauric is not configured");
const client = new TauricClient({ apiKey: settings.tauricKey });
process.umask(0o077);
const root = new URL("../../evaluation/g11/financials/", import.meta.url);
mkdirSync(root, { recursive: true });
const issuers = ["MSFT", "ORCL", "ADBE", "CRM", "NOW", "FCX", "NEM", "NUE", "CAT", "ETN", "AMZN", "AVGO"];
const cuts = ["2026-03-31", "2026-06-30", "2026-09-30"];
const pilot = process.argv.includes("--pilot");
let calls = 0,
  failed = 0;
for (const cut of cuts)
  for (const symbol of issuers) {
    const name = `${symbol}-${cut}.json`;
    const verify = process.argv.includes("--verify-pilot");
    if (verify && name !== "MSFT-2026-03-31.json") continue;
    const path = new URL(verify ? "../pilot-receipt.json" : name, root);
    if (existsSync(path)) continue;
    if ((pilot && calls >= 1) || calls >= 36 || failed >= 3) break;
    calls++;
    try {
      const known_at = `${cut}T23:59:59Z`;
      const result = await client.statement(
        symbol,
        { statement: "income_statement", period_type: "quarterly", limit: 6, known_at },
        { signal: AbortSignal.timeout(20000) },
      );
      if (
        result.point_in_time?.basis?.facts !== "as_of_known_at" ||
        Date.parse(result.point_in_time.known_at) !== Date.parse(known_at)
      )
        throw Error("point in time unavailable");
      const periods = result.data.map((p) => ({
        end: p.period_end,
        lines: p.lines.map(({ line, value, period, unit_as_filed, field_states, sources }) => ({
          line,
          value,
          start: period?.start,
          unit: unit_as_filed,
          flags: field_states,
          sources: sources.map(({ accepted_at, accession, cik, form }) => ({
            accepted_at,
            accession,
            cik,
            form,
          })),
        })),
      }));
      writeFileSync(
        path,
        JSON.stringify({
          symbol,
          cut,
          known_at,
          basis: result.point_in_time.basis,
          observed: new Date().toISOString(),
          periods,
        }),
        { flag: "wx" },
      );
      console.log(symbol, cut, periods.length);
    } catch (e) {
      console.log(symbol, cut, e.kind ?? e.name);
      failed++;
    }
    await sleep(350);
  }
console.log({ calls, failed });
