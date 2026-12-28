// Independent checks after the trial. No scores are changed.

import { setTimeout as wait } from "node:timers/promises";
import { yahooProvider } from "../../dist/data/yahoo/provider.js";
import { cut, events, h, news, once, read } from "./common.mjs";

const { download, match } = await h("documents", "B");
const { daily } = yahooProvider().capabilities.priceHistory;
const allowed = [
  "investor.vistracorp.com",
  "www.gevernova.com",
  "www.northsidepcsnellville.com",
  "investors.gilead.com",
];
const rows = new Set(["SPY"]);
const claims = [];
for (const [i, e] of events.entries()) {
  claims.push(news.find((n) => n.url === e.incident.url));
  for (const arm of ["first", "A", "B"]) {
    const { answer } = read(arm + "-" + i);
    for (const x of answer.ideas) if (/^[A-Z]{1,5}$/.test(x.symbol)) rows.add(x.symbol);
    if (arm === "first") claims.push(...answer.claims);
  }
}
const result = await once("independent-online", async () => {
  const proofs = [];
  for (const x of claims) {
    try {
      const u = new URL(x.url);
      u.hash = "";
      const doc = await download(u, allowed);
      proofs.push({
        status: match(doc.pages, x.quote) ? "match" : "not-found",
        digest: doc.digest,
        url: x.url,
      });
    } catch (e) {
      proofs.push({ status: "unavailable", reason: e.message.slice(0, 40) });
    }
  }
  return proofs;
});
console.log(
  "extra proof",
  result.map((x) => x.status),
);
const start = new Date(Date.parse(cut) - 60 * 864e5).toISOString().slice(0, 10);
for (const symbol of rows) {
  try {
    const bars = await once("price-" + symbol, async () => {
      await wait(700);
      const data = await daily(symbol, { from: start, to: cut });
      return data.bars.filter((x) => x.date <= cut).map(({ date, close }) => ({ date, close }));
    });
    const last = bars.at(-1);
    console.log(
      symbol,
      last?.date,
      last && bars.length >= 22 ? (100 * (last.close / bars.at(-22).close - 1)).toFixed(2) : null,
    );
  } catch (e) {
    console.log(symbol, e.kind ?? "missing");
  }
}
