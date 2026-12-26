// Independent metadata cross-check, excluded from the already frozen score.
import { existsSync, writeFileSync } from "node:fs";
import { loadSettings, resolvePaths } from "../dist/config/index.js";
import { TauricClient } from "../dist/data/tauric/client.js";
import { tauricProvider } from "../dist/data/tauric/provider.js";
import { dir, research } from "./read.ts";

const mapped = [
  { match: /Lumentum/i, symbol: "LITE" },
  { match: /Corning/i, symbol: "GLW" },
];
const { tauricKey } = await loadSettings(process.env, { paths: resolvePaths() });
if (!tauricKey) throw Error("Tauric is not configured");
const { filings, news } = tauricProvider(new TauricClient({ apiKey: tauricKey })).capabilities;
const file = new URL("corroboration.json", dir);
if (existsSync(file)) throw Error("Use existing receipts");
const results = [];
for (const { match, symbol } of mapped) {
  const item = research.intake.find((x) => match.test(x.event.title) && x.event.source === "nvidia");
  if (!item) continue;
  const { day, id } = item.event;
  const cutoff = `${item.day}T20:00:00Z`;
  const record = { symbol, id, day, cutoff, observed: new Date().toISOString(), gaps: [] };
  try {
    const page = await filings.list(
      symbol,
      { forms: ["8-K"], limit: 30 },
      { signal: AbortSignal.timeout(18000) },
    );
    record.filings = page.data
      .filter(
        (x) =>
          x.accepted_at &&
          x.filed >= day &&
          Date.parse(x.accepted_at) <= Date.parse(cutoff) &&
          !x.predecessor,
      )
      .map((x) => ({ accession: x.accession, at: x.accepted_at, form: x.form, items: x.items, url: x.url }));
  } catch (e) {
    record.gaps.push(`filings ${e.kind ?? e.name}`);
  }
  try {
    const page = await news.articles(
      { symbol, since: `${day}T00:00:00Z`, until: cutoff, limit: 20 },
      { signal: AbortSignal.timeout(18000) },
    );
    record.newsCount = page.articles.filter(
      (x) => x.published_at && Date.parse(x.published_at) <= Date.parse(cutoff) && /nvidia/i.test(x.title),
    ).length;
  } catch (e) {
    record.gaps.push(`news ${e.kind ?? e.name}`);
  }
  results.push(record);
  console.log(symbol, record.filings?.length, record.newsCount, record.gaps);
}
writeFileSync(file, JSON.stringify(results, null, 2), { mode: 0o600, flag: "wx" });
