// Verify locally frozen observations independently, without any external calls.
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { hash, peers, source } from "./domain.ts";
import { select } from "./engine.ts";
import { evaluate } from "./evaluate.ts";
import { dir, policy, research, tape } from "./read.ts";

const raw = readFileSync(new URL("sources.json", dir), "utf8");
assert.equal(hash(raw), policy.news);
const items = source.array().parse(JSON.parse(raw).rows);
const scored = evaluate(research, tape, policy.windows);
const rows = research.routes.filter((x) => x.status === "watch");
assert.ok(rows.length > 0);
const dates = Object.keys(tape).sort();
const slice = (t: string) => Object.fromEntries(Object.entries(tape).filter(([d]) => d <= t));
const expected = new Set<string>();
const observed = new Set<string>();
for (const day of new Set(rows.map((x) => x.day))) {
  const original = rows.filter((x) => x.day === day).map((x) => x.cycle);
  // Rebuild from an entirely truncated feed and price panel on every decision date.
  const asof = select(
    items.filter((x) => x.day < day && (x.availableDay ?? x.day) < day),
    slice(day),
  );
  const rebuilt = asof.routes.filter((x) => x.day === day && x.status === "watch").map((x) => x.cycle);
  assert.deepEqual(rebuilt, original);
  for (const x of original) expected.add(x);
  for (const x of rebuilt) observed.add(x);
}
assert.deepEqual(observed, expected);
assert.equal(hash(JSON.parse(JSON.stringify(select(items, tape)))), hash(research));
function leadership(i: number, sym: string) {
  const start = tape[String(dates[i - 20])],
    end = tape[String(dates[i])];
  if (!start || !end) return null;
  const gross = (k: string) => Number(end[k]) / Number(start[k]);
  if (!peers.concat("SPY").every((x) => Number.isFinite(gross(x)))) return null;
  const above = peers.filter((k) => gross(k) > gross(sym) || (gross(k) === gross(sym) && k < sym)).length;
  return above < Math.floor(peers.length / 5) && gross(sym) > gross("SPY");
}
for (const row of scored.rows) {
  const i = dates.indexOf(row.day);
  assert.equal(leadership(i, row.target), false);
  const path = Array.from({ length: 6 }, (_, k) => leadership(i + k + 1, row.target));
  const j = path.slice(0, 5).findIndex((v) => v !== false);
  const expected =
    j === -1
      ? "miss"
      : path[j] === null || path[j + 1] === null
        ? "pending"
        : path[j + 1]
          ? "confirmed"
          : "temporary";
  assert.equal(row.status, expected);
}
const db = new DatabaseSync(new URL("research.sqlite", dir), { readOnly: true });
try {
  assert.equal(db.prepare("SELECT count(*) n FROM thesis").get()?.n, 2 * rows.length);
  assert.equal(db.prepare("SELECT count(*) n FROM thesis WHERE first_visible_ms IS NOT NULL").get()?.n, 0);
  assert.equal(db.prepare("SELECT count(*) n FROM paper_order").get()?.n, 0);
  assert.equal(
    db
      .prepare(
        "SELECT count(*) n FROM snapshot_ref r JOIN snapshot s ON s.id=r.snapshot JOIN journal j ON j.id=r.event WHERE max(j.recorded_ms,j.available_ms)>s.cutoff_ms OR j.seq>s.max_seq",
      )
      .get()?.n,
    0,
  );
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  console.log(
    rows.length,
    "signals",
    new Set(rows.map((x) => x.day)).size,
    "as-of replays; all labels reproduced",
  );
} finally {
  db.close();
}
