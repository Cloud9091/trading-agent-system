import assert from "node:assert/strict";
import test from "node:test";
import { TauricClient } from "../../dist/data/tauric/client.js";
import { normalizeResponse } from "../../dist/data/tauric/compat.js";
import { headlines } from "./market/live.mjs";
import { summarize } from "./market/prices.mjs";

const published = "2030-01-02T14:00:00Z";
const listed = "2030-01-02T14:15:00Z";
const available = "2030-01-02T15:00:00Z";
const article = {
  id: "art_one",
  title: "Report",
  publisher: null,
  url: null,
  published_at: published,
  listed_at: listed,
  available_at: available,
  word_count: 12,
  annotations: null,
  field_states: {},
  story_members: null,
};
function client(data) {
  return new TauricClient({
    apiKey: "test",
    fetch: async () =>
      Response.json({
        object: "list",
        next_cursor: null,
        data,
        freshness: { through: available, field_states: {} },
      }),
  });
}

test("mixed news formats preserve explicit timestamps and enforce availability", async () => {
  const rows = [
    article,
    { ...article, id: "art_two", published_at: null },
    { ...article, id: "art_three", published_at: null, listed_at: null },
    { ...article, id: "art_four", article_time: listed, article_time_kind: "listed" },
    { ...article, id: "art_five", article_time: null, article_time_kind: null },
  ];
  const api = client(rows);
  assert.deepEqual(
    (await api.news()).data.map((x) => [x.article_time, x.article_time_kind]),
    [
      [published, "published"],
      [listed, "listed"],
      [available, "available"],
      [listed, "listed"],
      [null, null],
    ],
  );
  assert.equal((await headlines(api, listed)).entries.length, 0);
  assert.equal((await headlines(api, available)).entries.length, 4);
  await assert.rejects(client([{ ...article, word_count: "bad" }]).news(), /word_count/);
});

test("compact equity changes use their own session and keep expanded values intact", () => {
  const date = "2030-01-02",
    prior = "2029-12-31";
  const row = {
    instrument: { key: "series:index", name: "Index" },
    group: "index",
    session_date: date,
    price: 102,
    previous_close: { value: 100, date: prior },
    change: { from_value: 100, from_period: { end: prior }, percent: 2 },
    previous_change: { from_value: 98, from_period: { end: "2029-12-28" } },
  };
  const body = { data: [row], breadth: { session_date: date }, freshness: { stale: false } };
  normalizeResponse("/v1/markets/equity/summary", body);
  assert.equal(row.change.to_value, 102);
  assert.equal(row.change.basis, "previous_close");
  assert.equal(row.previous_change.to_value, 100);
  assert.equal(row.previous_change.to_period.end, prior);
  assert.equal(summarize({ data: body, seen: available }, available).indices[0].change, 2);
  row.change.to_period = null;
  normalizeResponse("/v1/markets/equity/summary", body);
  assert.equal(summarize({ data: body, seen: available }, available).indices.length, 0);
});

test("news switches page key once on an explicit rename and preserves filters", async () => {
  const requests = [];
  const api = new TauricClient({
    apiKey: "test",
    fetch: async (request) => {
      const params = new URL(request.url).searchParams;
      requests.push(Object.fromEntries(params));
      if (params.has("after") || params.get("cursor") === "expired") {
        const message = params.has("after")
          ? "`after` is not a parameter of this operation; use `cursor`."
          : "expired cursor";
        return Response.json(
          { error: { code: "invalid_request", retry: "change_request", message } },
          { status: 422 },
        );
      }
      return Response.json({
        object: "list",
        next_cursor: null,
        data: [article],
        freshness: { through: available, field_states: {} },
      });
    },
  });
  await api.news({ impact: "high", after: "page2" });
  await api.news({ impact: "high", after: "page3" });
  await assert.rejects(api.news({ after: "expired" }), /expired cursor/);
  assert.deepEqual(requests, [
    { impact: "high", after: "page2" },
    { impact: "high", cursor: "page2" },
    { impact: "high", cursor: "page3" },
    { cursor: "expired" },
  ]);
});
