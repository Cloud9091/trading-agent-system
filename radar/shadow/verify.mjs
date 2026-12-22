import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { grade } from "../grade.mjs";
import { folder, sectors } from "./collect.mjs";
import { archive, hash, replay } from "./replay.mjs";

const report = JSON.parse(readFileSync(folder + "report.json"));
const m = archive();
assert.equal(hash(m), report.input);
assert.equal(hash(readFileSync(new URL("protocol.md", import.meta.url), "utf8")), report.protocol);
assert.equal(
  report.promote,
  report.test.stats.every((s) => s.pass),
);
for (const k of ["dev", "test", "recent"]) {
  const t = report[k],
    { rows, ...r } = replay(m, t.start, t.end);
  assert.deepEqual(r, t);
  assert.deepEqual(rows, JSON.parse(readFileSync(folder + k + "-observations.json")));
  for (const row of rows) {
    const check = grade(
      m,
      {
        issued: row.date + "T22:00:00Z",
        sector: row.F.ids,
        quant: row.B.ids,
        baseline: row.A.ids,
        universe: sectors.map((s) => [s.id, "sector"]),
      },
      row.h,
    );
    assert.equal(check.from, row.from);
    assert.equal(check.to, row.to);
    for (const [a, b] of [
      ["F", "sector"],
      ["B", "quant"],
      ["A", "baseline"],
    ]) {
      assert.equal(check.scores[b].hits, row[a].hits);
      assert.equal(check.scores[b].excess, row[a].excess);
    }
  }
  console.log(k, rows.length, "paired outcomes reproduced");
}
const expected = [117, 145, 87];
const recent = report.recent.stats;
assert.deepEqual(
  recent.map((t) => Math.round(t.n * t.B.hits)),
  expected,
);
assert.deepEqual(
  recent.map((t) => Math.round(t.n * t.A.hits)),
  [147, 162, 98],
);
assert.deepEqual(report.recent.overlap.B, [142, 126, 116]);
console.log("original 164-day v2 diagnostic reproduced");
