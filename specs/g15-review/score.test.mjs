import assert from "node:assert/strict";
import test from "node:test";
import { match, permitted, shareReads } from "../../discovery/hybrid/documents.mjs";
import { fromResearch, withReview } from "../../discovery/hybrid/market/ideas.mjs";
import { packet, pairs } from "./cases.mjs";
import { documentDesk } from "./documents.mjs";
import { add, score } from "./score.mjs";

const row = (id, x = {}) => ({ id, counter: `counter ${id}`, next: "n", evidence: [], ...x });
test("each input has one state and extra rows cannot raise the count", () => {
  const inputs = ["a", "b", "c", "d", "e", "f"].map((id) => ({ id, symbol: id.toUpperCase() }));
  const quotes = [
    { key: "e1", url: "u", quote: "q1", claim: "c1", symbols: ["A"] },
    { key: "e2", url: "u", quote: "q2", claim: "c2", symbols: ["B"] },
  ];
  const checks = [
    row("a", {
      evidence: [
        { key: "e1", scope: "transaction" },
        { key: "e9", scope: "company" },
      ],
    }),
    row("a", {
      evidence: [
        { key: "e1", scope: "transaction" },
        { key: "e9", scope: "company" },
      ],
    }),
    row("b", { counter: "", hold: "no data" }),
    row("c", { counter: "판단 유보: no data" }),
    row("d"),
    row("d", { counter: "another" }),
    row("e", { next: "", evidence: [{ url: "u", quote: "q2", scope: "product" }] }),
    row("zz"),
  ];
  const out = score(inputs, quotes, { checks }, ["c2"]);
  assert.deepEqual(
    [out.reviewed, out.held, out.conflict, out.noNext, out.missing, out.unknownIds, out.duplicates],
    [1, 2, 1, 1, 1, 1, 2],
  );
  assert.deepEqual([out.wrongQuotes, out.otherCompany, out.unconfirmedTransactions], [1, 1, 1]);
  assert.equal(score(inputs, quotes, null).notRun, 6);
  assert.equal(add([out, out]).total, 12);
});
test("the two sides of a pair differ in one quotation only", () => {
  for (const pair of pairs) {
    const [a, b] = ["a", "b"].map((side) => packet(pair, side));
    assert.notEqual(pair.swap.a, pair.swap.b);
    const plain = (x, side) => JSON.stringify(x).replaceAll(pair.swap[side], "KEY");
    assert.equal(plain(a, "a"), plain(b, "b"));
    // Expected answers stay outside the request.
    for (const text of [...pair.expect.a, ...pair.expect.b, pair.facts.a, pair.facts.b])
      assert.ok(!JSON.stringify([a, b]).includes(text));
  }
});
test("the product and the scorer give the same state to the same row", () => {
  const { event, round } = packet(pairs[0], "a");
  const at = round.receipt.at;
  const selection = fromResearch(event, [round], [], at);
  const inputs = selection.ideas.map((x, i) => ({ id: `h${i + 1}`, symbol: x.symbol }));
  const rows = [
    [row("h1")],
    [row("h1", { next: "" })],
    [row("h1", { next: " \n" })],
    [row("h1", { counter: " " })],
    [row("h1", { counter: "", next: "" })],
    [row("h1", { counter: "", next: "", hold: "no data" })],
    [row("h1", { counter: "판단 유보: no data", next: "" })],
    [row("h1"), row("h1", { next: "" })],
    [row("h1"), row("h1")],
    [],
  ];
  const states = ["reviewed", "noNext", "held", "notRun", "missing", "conflict", "empty"];
  const seen = new Set();
  for (const answer of [...rows.map((checks) => ({ checks })), undefined]) {
    const ours = withReview(selection, [], answer, at);
    const theirs = score(inputs, [], answer);
    assert.deepEqual(
      ours.ideas.map((x) => x.reviewState.status),
      theirs.states.map((x) => x.status),
    );
    for (const k of ["total", ...states]) assert.equal(ours.reviewStats[k], theirs[k], k);
    assert.equal(
      states.reduce((n, k) => n + ours.reviewStats[k], 0),
      inputs.length,
    );
    for (const x of theirs.states) seen.add(x.status);
  }
  assert.deepEqual([...seen].toSorted(), states.toSorted());
});
test("both arms share one copy and only versions and results are saved", async () => {
  const secret = "a long private body that must not be saved anywhere";
  const quote = "one exact sentence that both arms quote";
  const url = "https://www.sec.gov/doc";
  let body = `${secret}. ${quote}.`,
    loads = 0,
    saved = "";
  const start = (records = {}) =>
    documentDesk({
      read: shareReads(async (u) => {
        loads++;
        if (u.pathname !== "/doc") throw Error("HTTP 429");
        return { pages: [body], digest: `raw-${loads}`, kind: "html" };
      }),
      match,
      permitted,
      allowed: ["sec.gov"],
      records,
      save: (x) => {
        saved = JSON.stringify(x);
      },
    });
  let verify = start();
  const [one, two, absent] = await Promise.all([
    verify({ url, quote }),
    verify({ url: `${url}#page=2`, quote }),
    verify({ url, quote: "another sentence that is not in the text" }),
  ]);
  assert.deepEqual([one.status, absent.status, loads], ["match", "not-found", 1]);
  assert.deepEqual(two, one);
  assert.equal(absent.digest, one.digest);
  assert.equal((await verify({ url: "https://other.example/a", quote })).status, "domain");
  assert.doesNotMatch(saved, /private body|pages|both arms quote/);
  assert.ok(saved.length < 1200, saved);
  // A stopped run goes on: old answers need no document, the same text is the same version.
  verify = start(JSON.parse(saved));
  assert.deepEqual(await verify({ url, quote }), one);
  assert.equal(loads, 1);
  const more = await verify({ url, quote: "a long private body that must not be saved" });
  assert.deepEqual([more.status, more.digest, loads], ["match", one.digest, 2]);
  // A changed text never joins the saved version.
  body += " A new line.";
  verify = start(JSON.parse(saved));
  const late = await verify({ url, quote: "body that must not be saved anywhere" });
  assert.deepEqual(late, { status: "unavailable", reason: "다른 판본" });
  assert.deepEqual(await verify({ url, quote }), one);
  // One failure serves both arms and is not asked again.
  const bad = { url: "https://www.sec.gov/bad", quote };
  assert.equal((await verify(bad)).reason, "HTTP 429");
  const before = loads;
  assert.equal((await start(JSON.parse(saved))(bad)).reason, "HTTP 429");
  assert.equal(loads, before);
});

async function grade(id, side, checks, reversed = false) {
  const { scorePairs } = await import("./pair-score.mjs");
  const pair = pairs.find((p) => p.id === id);
  const { round } = packet(pair, side, reversed);
  const inputs = round.answer.ideas.map((x, i) => ({ ...x, id: `h${i + 1}` }));
  const quotes = round.answer.claims.map((x, i) => ({ ...x, key: `e${i + 1}`, claim: x.key }));
  return scorePairs(id, side, inputs, quotes, { checks });
}
const ref = (key, scope = "product", use) => ({ key, scope, use });
test("all 72 hypothesis and quotation pairs have a scope, a relation and a reason", async () => {
  for (const pair of pairs)
    for (const side of ["a", "b"]) {
      const result = await grade(pair.id, side, []);
      assert.equal(result.details.length, 9);
      assert.ok(
        result.details.every(
          (x) => x.reason && x.relation && ["none", "company", "product"].includes(x.scope),
        ),
      );
      assert.equal(result.missing, 3);
    }
});
test("the purchase option opposes guaranteed sales and the supply order cannot prove maintenance", async () => {
  const checks = [
    row("h1", { evidence: [ref("e1", "product", "support"), ref("e1", "product", "support")] }),
  ];
  const a = await grade("obligation", "a", checks);
  assert.equal(a.duplicates, 1);
  assert.equal(a.correct, 1);
  const b = await grade("obligation", "b", checks);
  assert.equal(b.opposedAsSupport, 1);
  const c = await grade("increment", "a", [row("h1"), row("h2", { evidence: [ref("e1")] })]);
  assert.equal(c.wrong, 1);
  assert.ok(c.missed > 0);
});
test("held and missing links, unknown direction, and legacy transaction labels stay separate", async () => {
  const held = await grade("rights", "a", [row("h1", { counter: "", hold: "hold", evidence: [ref("e1")] })]);
  assert.equal(held.heldLinks, 1);
  assert.equal(held.correct, 0);
  assert.ok(held.missingExpected > 0);
  const rev = await grade("rights", "b", [row("h3", { evidence: [ref("e1", "transaction")] })], true);
  assert.equal(rev.transactions, 1);
  assert.equal(rev.opposedUnknown, 1);
  assert.equal(rev.opposedAsSupport, 0);
  const old = await grade("rights", "a", [row("h1", { evidence: [ref("e1", "transaction")] })]);
  assert.deepEqual([old.correct, old.missed, old.wrong, old.legacyExpected], [0, 0, 0, 1]);
  const pair = pairs.find((p) => p.id === "shipping");
  const { url, quote } = packet(pair, "a").round.answer.claims[2];
  const existing = await grade("shipping", "a", [
    row("h2", { evidence: [{ url, quote, scope: "product" }] }),
  ]);
  assert.equal(existing.contractOnly, 1);
  assert.equal(existing.wrong, 0);
});
