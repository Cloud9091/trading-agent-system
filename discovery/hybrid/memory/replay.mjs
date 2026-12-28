// Replay official articles against the original P1 snapshot, with a clean DB and no network.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { execution } from "../runtime/execution.mjs";
import { read } from "../store.mjs";
import events from "./aaoi.json" with { type: "json" };
import { journal } from "./journal.mjs";
import { sourceId } from "./market.mjs";
import { drain, enqueue, history, paths, seed, sources } from "./watch.mjs";

const original = journal();
const path = paths(original).find(
  (x) => x.symbol === events[0].symbol && sources(original, x.id).some((s) => s.id === sourceId(events[0])),
);
if (!path) throw Error("Run the AAOI sample first");
const recorded = history(original, path.id);
const docs = sources(original, path.id);
const input = read(`runs/${path.key}.json`);
original.close();
const dir = mkdtempSync(new URL("fixture-", execution.root));
try {
  for (const n of events) {
    const db = journal(join(dir, "simulation.sqlite"));
    try {
      seed(db, input, path.key);
      const id = sourceId(n);
      const doc = docs.find((x) => x.id === id);
      const change = recorded.find((x) => x.source === id);
      const at = change?.recorded ?? doc.observed;
      assert.equal(enqueue(db, n, at.slice(0, 10)), 1);
      await drain(db, false, undefined, () => at);
      assert.deepEqual(sources(db, path.id).at(-1), doc);
      const latest = history(db, path.id).at(-1);
      if (change) assert.deepEqual(latest.edges, change.edges);
      assert.equal(enqueue(db, n, at.slice(0, 10)), 0);
      assert.equal(db.get("SELECT count(*) n FROM calls").n, 0);
    } finally {
      db.close();
    }
  }
  const db = journal(join(dir, "simulation.sqlite"));
  const versions = history(db, path.id);
  assert.deepEqual(
    versions.map((x) => x.edges.growth.state),
    ["inferred", "supported", "conflict"],
  );
  assert.ok(versions.every((x) => x.edges.rotation.state === "inferred"));
  assert.equal(sources(db, path.id).at(-1).skip, "대상 제품 언급 없음");
  assert.ok(
    paths(db)
      .filter((x) => x.id !== path.id)
      .every((p) => history(db, p.id).length === 1),
  );
  db.close();
  console.log("PASS · 3 articles, 2 revisions, 0 calls");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
