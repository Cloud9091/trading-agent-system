import assert from "node:assert/strict";
import test from "node:test";
import { cachedMarketReader } from "./vault.mjs";

const fixture = (result, status = 200) =>
  cachedMarketReader(
    (action) => {
      assert.equal(action, "token");
      return { access: "test", expires: Date.now() + 600000 };
    },
    async (url, opts) => {
      assert.equal(new URL(url).origin, "https://openapi.tossinvest.com");
      assert.equal(opts.method, "GET");
      assert.equal(opts.redirect, "error");
      assert.deepEqual(Object.keys(opts.headers), ["Authorization"]);
      return Response.json({ result }, { status });
    },
  );
test("read only catalog, US members and optional rankings", async () => {
  assert.equal(
    (await fixture({ sectors: [{ sectorId: 1, name: "example", depth: 0 }] })("sectors"))[0].sectorId,
    "1",
  );
  assert.deepEqual(await fixture({ stocks: [{ symbol: "ABC", price: 100 }] })("sector-stocks", "1"), ["ABC"]);
  const meta = await fixture([{ symbol: "ETF", securityType: "ETF", isCommonShare: true, status: "ACTIVE" }])(
    "stock-meta",
    "ETF",
  );
  assert.equal(meta[0].securityType, "ETF");
  const ranks = await fixture({
    rankedAt: "2026-01-01T01:00Z",
    rankings: [{ symbol: "ABC", rank: 2, price: 111 }],
  })("rankings", "MARKET_TRADING_AMOUNT", "1d");
  assert.deepEqual(ranks.items, [{ symbol: "ABC", rank: 2 }]);
});
for (const status of [401, 403, 429])
  test("no refresh or retry on " + status, async () => {
    await assert.rejects(fixture({}, status)("sectors"), (e) => e.status === status);
  });
test("reject account routes, malformed requests, missing fields and expired token", async () => {
  for (const args of [
    ["accounts"],
    ["holdings", "1"],
    ["sector-stocks", "../"],
    ["rankings", "other", "1w"],
    ["stock-meta", "A?"],
    ["sectors"],
  ])
    await assert.rejects(fixture({})(...args));
  await assert.rejects(cachedMarketReader(() => null)("sectors"));
});
