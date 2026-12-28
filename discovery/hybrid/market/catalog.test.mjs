import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { loadPlan } from "../memory/discovery.mjs";
import { journal } from "../memory/journal.mjs";
import { research } from "../research.mjs";
import { resolveExecution } from "../runtime/execution.mjs";
import { researchRequest } from "../search.mjs";
import { collectSnapshot, expandMembers, resolveBranches } from "./catalog.mjs";
import { prepareExpansion } from "./discovery.mjs";
import { actions } from "./view.mjs";

const at = "2026-12-01T12:00:00.000Z";
const event = {
  id: "item",
  day: "2026-12-01",
  url: "https://example.org/x",
  event: "new original discovery",
};
const branch = {
  field: "test",
  aliases: [],
  question: "why",
  companies: [{ symbol: "NEW", product: "sensor", question: "timing?" }],
};
const catalog = [{ name: "test", sectorId: "5" }];
const route = { eventKey: event.url, revision: "new", branches: [branch] };
const get = async (cmd, ...args) => ({
  at,
  data:
    cmd === "sectors"
      ? catalog
      : cmd === "sector-stocks"
        ? ["OLD", "ETF", "NEW", "DR", "HALT", "UNK", "NEXT"]
        : args
            .filter((x) => x !== "UNK")
            .map((symbol) => ({
              symbol,
              securityType: symbol === "ETF" ? "ETF" : symbol === "DR" ? "DEPOSITARY_RECEIPT" : "STOCK",
              status: symbol === "HALT" ? "HALTED" : "ACTIVE",
              listDate: symbol === "NEXT" ? "2026-12-02" : undefined,
              isCommonShare: true,
            })),
});
test("fresh v8 only, disabled by default and shadow never online", () => {
  assert.equal(resolveExecution("compatible").schema, 4);
  assert.equal(resolveExecution("test").schema, 7);
  for (const discovery of ["catalog", "observe", "both"])
    assert.equal(resolveExecution("test", { discovery }).schema, 8);
  assert.equal(resolveExecution("shadow", { discovery: "both" }).allowNetwork, false);
  assert.throws(() => resolveExecution("compatible", { discovery: "catalog" }));
  const file = join(mkdtempSync(join(tmpdir(), "g15-")), "old.sqlite");
  journal(file, 7).close();
  assert.throws(() => journal(file, 8), /fresh/);
  const old = journal(file, 7);
  assert.equal(old.get("pragma user_version").user_version, 7);
  old.close();
});
test("membership is dated and security type wins over common share flag", async () => {
  const [b] = resolveBranches(route, catalog);
  const s = await collectSnapshot(await get("sectors"), [b, b], get);
  assert.equal(s.units.length, 1);
  assert.equal(expandMembers(b, [], s, "2026-11-30").rows.length, 0);
  assert.deepEqual(
    expandMembers(b, ["OLD"], s, at).rows.map((r) => r.disposition),
    ["known", "instrument", "unchecked", "receipt", "inactive", "unknown", "inactive"],
  );
});
test("an ambiguous sector does not suppress or redirect a public question", async () => {
  assert.equal(resolveBranches(route, [...catalog, ...catalog])[0].reason, "ambiguous");
  const x = await collectSnapshot(await get("sectors"), [{ sectorId: "5" }], async () => {
    throw Object.assign(Error(), { status: 429 });
  });
  assert.equal(x.gaps[0].reason, "429");
});
test("persist at cutoff, no duplicate or late plans. Broker data cannot enter a hosted request", async () => {
  const db = journal(":memory:", 8);
  const payload = { ...route, symbols: ["OLD"], followups: [{ question: "one" }, { question: "two" }] };
  const run = (get) => prepareExpansion(db, event, { ideas: [] }, { payload, get, recorded: at });
  const a = await run(get),
    b = await run(get);
  assert.equal(a.id, b.id);
  assert.equal(db.get("SELECT count(*) n FROM discovery_checks").n, 7);
  assert.equal(loadPlan(db, event, "2026-11-01"), null);
  assert.equal(loadPlan(db, { ...event, event: "revised" }, at), null);
  assert.equal(a.selected[0].symbol, "NEW");
  const fallback = await run(async () => {
    throw Error("offline");
  });
  assert.deepEqual(a.task, fallback.task);
  assert.equal(fallback.selected.length, 0);
  const req = researchRequest(event, event.day, { question: "initial", claims: [] }, true, a.task).request;
  assert.ok(req.includes("timing?") && req.includes("one") && req.includes("two") && !req.includes("HALT"));
  assert.deepEqual(db.all("pragma foreign_key_check"), []);
  db.close();
});
test("all questions kept including no confirmed candidate and no propagation after withdrawal", () => {
  const row = {
    date: event.day,
    url: event.url,
    headline: event.event,
    route: "discovery",
    revision: "new",
    proof: {},
  };
  const view = {
    paths: [],
    news: [row],
    selection: {
      ideas: [{ id: "x", sourceUrl: event.url }],
      followups: [
        { idea: "x", question: "one" },
        { idea: "x", question: "two" },
      ],
      candidates: [],
    },
  };
  assert.equal(actions(view)[0].payload.followups.length, 2);
  const prior = actions(view)[0].id;
  view.selection.followups[1].question = "new evidence?";
  assert.notEqual(actions(view)[0].id, prior);
  assert.equal(actions({ ...view, rank: 20 })[0].id, actions(view)[0].id);
  assert.deepEqual(actions({ ...view, news: [{ ...row, revision: "withdrawal" }] }), []);
});
test("only an unresolved question opens an empty second round, still at most two rounds", async () => {
  const first = { answer: { ideas: [], firms: [], claims: [], question: "" }, receipt: { usage: {}, at } };
  const calls = [];
  const out = await research(event, event.day, false, {
    search: async (...args) => {
      calls.push(args);
      return first;
    },
    expand: async () => ({ task: { pending: ["gap"], questions: [] }, gaps: [] }),
  });
  assert.equal(out.rounds.length, 2);
  assert.deepEqual(calls[1][4].pending, ["gap"]);
  assert.equal(out.selection.candidates.length, 0);
});
test("local join rejects later and personal signals, tags cannot promote a stock", async () => {
  const { localReview } = await import("./expand.mjs");
  const selected = [{ symbol: "NEW", disposition: "hypothesis" }];
  const news = { title: "Mention", source: "feed", url: "https://example.org", symbols: ["NEW"], at };
  const got = localReview(
    { rows: selected, selected, routes: [] },
    { ideas: [] },
    [
      news,
      { ...news, url: "https://late.example", available: "2027-01-01" },
      { ...news, url: "https://private.example", source: "expert" },
    ],
    at,
  );
  assert.equal(got.queries[0].status, "tag-only");
  assert.equal(got.matches[0].items.length, 1);
});
test("optional budget hold leaves the first answer in place", async () => {
  const r = await research(event, event.day, false, {
    search: async () => ({
      answer: { ideas: [], firms: [], claims: [], question: "" },
      receipt: { usage: {}, at },
    }),
    allowAdditional: () => false,
    expand: async () => ({ task: { pending: ["test"], questions: [] }, gaps: [] }),
  });
  assert.equal(r.rounds.length, 1);
  assert.ok(r.gaps.includes("추가 질문 예산 보류"));
});
test("date change, uncertain listings, and newly seen public evidence do not backfill old decisions", async () => {
  const { expansion } = await import("./expand.mjs");
  const [b] = resolveBranches(route, catalog);
  const snap = await collectSnapshot(await get("sectors"), [b], get);
  const ref = { symbol: "OLD", branch: b.id, url: "https://example.org/notice", at: "2026-12-01T13:00:00Z" };
  const base = {
    event: route,
    branches: [branch],
    baseline: [],
    catalog,
    snapshot: snap,
    publicEvidence: [ref],
  };
  const early = expansion({ ...base, recorded: at }),
    late = expansion({ ...base, recorded: "2026-12-01T14:00:00Z" });
  assert.equal(early.selected[0].symbol, "NEW");
  assert.equal(late.selected[0].symbol, "OLD");
  assert.equal(late.selected[0].disposition, "public-source");
  assert.deepEqual(early.task, late.task);
});
