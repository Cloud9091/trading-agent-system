import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { boot } from "../../specs/investing/contracts.ts";
import { briefing } from "./memory/brief.mjs";
import { day, journal } from "./memory/journal.mjs";
import { mentions, originOf, sourceId } from "./memory/market.mjs";
import profile from "./memory/research.json" with { type: "json" };
import { active, drain, enqueue, expire, history, paths, seed, sources } from "./memory/watch.mjs";

const sample = {
  created: new Date(Date.now() - 3600000).toISOString(),
  cases: [
    {
      event: { id: "optics", url: "https://www.sec.gov/start" },
      rounds: [
        {
          answer: {
            question: "1.6T?",
            thesis: "first",
            rotation: "orders",
            growth: "profit",
            invalid: "delay",
          },
        },
      ],
      critic: { answer: { verdict: "start", counter: "loss", next: "original question" } },
      firms: [
        { symbol: "AAA", keyword: "1.6T transceiver" },
        { symbol: "BBB", keyword: "VR" },
      ],
    },
  ],
};
const event = (name, extra = {}) => ({
  symbol: "AAA",
  day: day(),
  url: `https://www.sec.gov/${name}`,
  ...extra,
});
const doc = (n, signal) => ({
  ...n,
  id: sourceId(n),
  origin: originOf(n),
  digest: n.url,
  observed: new Date().toISOString(),
  growth: signal,
  rotation: "neutral",
  reason: "new reason",
  next: `check ${n.url}`,
});
function open(file = ":memory:") {
  const db = journal(file);
  seed(db, sample, "base");
  return db;
}
async function put(db, n, signal) {
  enqueue(db, n);
  await drain(db, false, async (_p, _old, x) => doc(x, signal));
}
test("restart uses the previous question, keeps both sides, ignores duplicate input", async () => {
  const dir = mkdtempSync(join(tmpdir(), "watch-test-"));
  const file = join(dir, "memory.sqlite");
  let db = open(file);
  try {
    const [p, b] = paths(db);
    const n = event("one");
    await put(db, n, "supports");
    db.close();
    db = open(file);
    assert.equal(seed(db, sample, "other"), 0);
    const before = briefing(db);
    assert.equal(enqueue(db, n), 0);
    await drain(db, false, () => assert.fail("repeat"));
    assert.equal(briefing(db), before);
    enqueue(db, event("two"));
    await drain(db, false, async (_, prior, x) => {
      assert.equal(prior.next, `check ${n.url}`);
      return doc(x, "challenges");
    });
    const h = history(db, p.id);
    assert.deepEqual(
      h.map((x) => x.edges.growth.state),
      ["inferred", "supported", "conflict"],
    );
    assert.equal(h[2].parent, h[1].seq);
    assert.equal(h[2].edges.rotation.state, "inferred");
    assert.equal(history(db, b.id).length, 1);
    assert.equal(db.get("SELECT count(*) n FROM jobs WHERE kind='deep'").n, 1);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("only the intended evidence is replaced, withdrawal never revives an earlier version", async () => {
  const db = open(),
    p = paths(db)[0];
  const a = event("a"),
    b = event("b", { replaces: sourceId(a) });
  await put(db, a, "supports");
  assert.equal(enqueue(db, { ...b, symbol: "BBB" }), 0);
  await put(db, b, "challenges");
  assert.equal(history(db, p.id).at(-1).edges.growth.state, "challenged");
  assert.equal(enqueue(db, event("wrong", { replaces: sourceId(a) })), 0);
  await put(db, event("withdrawal", { replaces: sourceId(b), withdraw: true }), "neutral");
  assert.equal(active(sources(db, p.id), new Date().toISOString()).length, 0);
  assert.equal(history(db, p.id).at(-1).edges.growth.state, "inferred");
  db.close();
});
test("future observations and expirations do not change previous snapshots", async () => {
  const db = open(),
    p = paths(db)[0];
  assert.throws(() => enqueue(db, { ...event("later"), day: "2999-01-01" }));
  const n = event("now");
  assert.deepEqual(
    active([{ ...doc(n, "supports"), observed: "2999-01-01T00:00:00Z" }], new Date().toISOString()),
    [],
  );
  await put(db, n, "supports");
  const earlier = history(db, p.id);
  const future = new Date(Date.now() + 366 * 86400000).toISOString();
  expire(db, future);
  expire(db, future);
  const h = history(db, p.id);
  assert.deepEqual(h.slice(0, 2), earlier);
  assert.equal(h.length, 3);
  assert.equal(h.at(-1).edges.growth.state, "stale");
  db.close();
});
test("an abandoned lease is recoverable, late workers and double charges are excluded", () => {
  const db = open();
  db.queue("job", "p", "notice", {}, 1);
  const a = db.claim("job", 1);
  assert.equal(db.claim("job", 2), undefined);
  const b = db.claim("job", 900000);
  assert.throws(() => db.finish(a, "done"), /stale/);
  assert.throws(
    () =>
      db.finish(b, "done", null, () => {
        throw Error("crash");
      }),
    /crash/,
  );
  db.finish(b, "done");
  db.charge("call", "search", "job");
  assert.throws(() => db.charge("call", "search", "job"), /unsettled/);
  assert.throws(() => db.charge("x", "update", "test"), /unsettled/);
  db.settle("call", { receipt: { usage: { input_tokens: 200, output_tokens: 20 } } });
  assert.throws(() => db.charge("next", "search", "other"), /daily budget/);
  db.charge("follow", "search", "job");
  db.settle("follow", { receipt: { usage: null } });
  assert.throws(() => db.charge("y", "update", "test"), /unsettled/);
  db.close();
});
test("issuer alone and a similar product are insufficient", () => {
  assert.equal(mentions("800G transceiver", "1.6T transceiver"), false);
  assert.equal(mentions("1.6Tb optics", "1.6T transceiver"), true);
  assert.equal(mentions("11.6T equipment", "1.6T transceiver"), false);
  assert.throws(() => boot([{ ...profile, owner: "trade" }], []), /TOOL_DENIED/);
  assert.throws(() => boot([{ ...profile, provides: ["research@v1"] }], []), /TOOL_DENIED/);
});
