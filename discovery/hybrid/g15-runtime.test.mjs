import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { publishPages } from "./dashboard/pages.mjs";
import { journal } from "./memory/journal.mjs";
import { budget, decide, optionalBudget, optionalEstimate, start } from "./ops/plan.mjs";
import { runSlot } from "./ops/worker.mjs";
import { checkDatabase, localPath, resolveExecution } from "./runtime/execution.mjs";

test("development capabilities and files stay private", async () => {
  const modes = ["compatible", "test", "shadow"].map(resolveExecution);
  assert.equal(new Set(modes.map((x) => x.root.href)).size, 3);
  for (const x of modes) assert.ok(!x.publish && !x.collectPrivate && !x.install && !x.orders);
  assert.ok(!modes[2].allowNetwork);
  assert.throws(() => resolveExecution("production"));
  assert.throws(() => localPath("../../g13/watch.sqlite"));
  assert.throws(() => checkDatabase("/Users/production/watch.sqlite"));
  await assert.rejects(publishPages(null), /disabled/);
});
for (const from of [0, 4, 5, 6, 7])
  test("isolated migration from " + from + " resumes without touching legacy paths", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "g15-")),
      file = join(dir, "db.sqlite");
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    if (from) {
      const db = journal(file, from);
      db.run("INSERT INTO paths VALUES('i','X','X','one','day','{}')");
      db.close();
    }
    for (const path of [file, file, ":memory:"]) {
      const db = journal(path, 7);
      assert.equal(db.get("pragma user_version").user_version, 7);
      assert.deepEqual(db.all("pragma foreign_key_check"), []);
      assert.ok(db.get("select * from sqlite_master where name='relation_versions'"));
      assert.ok(db.get("select * from sqlite_master where name='idea_choices'"));
      if (from && path === file) assert.equal(db.get("select count(*) n from paths").n, 1);
      db.close();
    }
    assert.throws(() => journal(file, 4), /newer/);
  });
test("market receipts are independent once their usage is known", () => {
  const db = journal(":memory:");
  assert.equal(optionalBudget(db, start, { estimate: 70000, reserve: 100000 }), "운영 예산 우선");
  assert.equal(optionalBudget(db, start, { estimate: 70000, reserve: 20000 }), "");
  db.charge("x", "market", "market", start.slice(0, 10));
  assert.equal(optionalBudget(db, start, { estimate: 1 }), "사용량 미확인");
  db.settle("x", {
    receipt: { usage: { input_tokens: 150000, output_tokens: 10 }, searches: 6, searchControl: "observed" },
  });
  assert.equal(optionalBudget(db, start, { estimate: 10000 }), "");
  assert.equal(JSON.parse(db.get("select usage from calls").usage).searchControl, "observed");
  db.close();
});
test("holiday closing quote is valid for the pulse and operating status", () => {
  const db = journal(":memory:"),
    at = "2026-12-25T17:00:00.000Z";
  runSlot(
    db,
    "pulse",
    at,
    () => {
      db.run(
        "insert into pulses values(?,?)",
        at,
        JSON.stringify({
          cut: at,
          changes: [],
          risks: [],
          gaps: [],
          market: { date: "2026-12-24", indices: [{}] },
          sessions: { US: { date: "2026-12-25", closed: true, previous: "2026-12-24" } },
          leads: [],
          calendar: [],
        }),
      );
      return "";
    },
    () => at,
  );
  assert.equal(
    JSON.parse(db.get("select details from operations order by due desc limit 1").details).priceFresh,
    true,
  );
  db.close();
});
test("invalid schedule entry points do not access launch agents", async () => {
  const { spawnSync } = await import("node:child_process");
  for (const path of ["discovery/hybrid/schedule.py", "radar/schedule.py"]) {
    const run = spawnSync("python3", ["-B", path, "preview"], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
  }
});

const today = start.slice(0, 10);
function use(db, id, kind, tokens) {
  db.charge(id, kind, "one", today);
  db.settle(id, { receipt: { usage: { input: tokens, output: 0 } } });
}
test("a large market scan leaves research and optional estimates independent", () => {
  const db = journal(":memory:");
  use(db, "m", "market", 255439);
  assert.equal(decide(db, { kind: "심층 조사", due: start }, start).hold, "조사 후보 없음");
  db.run("INSERT INTO signals VALUES('fresh','source',NULL,?,0,'{}')", start);
  const task = { kind: "심층 조사", due: start };
  const pulse = {
    cut: start,
    leads: [{ id: "fresh", available: start, incident: { url: "https://example.org/fresh" } }],
  };
  assert.equal(decide(db, task, start, pulse).file, "run.mjs");
  use(db, "s", "search", 70000);
  assert.equal(optionalEstimate(db, start, "search", 0).hold, "");
  assert.equal(optionalBudget(db, start, { estimate: 74001 }), "운영 예산 우선");
  assert.throws(() => db.charge("dup", "market", "one", today), /daily budget/);
  db.close();
});
test("counter remains available after two searches, including deep overspend", () => {
  for (const last of [62897, 73000]) {
    const db = journal(":memory:");
    use(db, "a", "search", 92192);
    use(db, "b", "search", last);
    assert.equal(budget(db, start).hold, "조사 일일 예산 도달");
    assert.equal(optionalBudget(db, start, { kind: "counter", estimate: 16000 }), "");
    assert.throws(() => db.charge("other", "counter", "two", today), /daily budget/);
    use(db, "c", "counter", 4000);
    assert.throws(() => db.charge("dup", "counter", "one", today), /daily budget/);
    assert.equal(decide(db, { kind: "시장 탐색" }, start).file, "market.mjs");
    db.close();
  }
});
for (const state of ["unknown", "pending"]) {
  test(`${state} insight usage blocks only insight in both budget and charge`, () => {
    const db = journal(":memory:");
    db.charge("i", "insight", "one", today);
    if (state === "unknown") db.settle("i", {});
    assert.equal(budget(db, start).hold, "");
    for (const kind of ["market", "counter", "search", "update"]) {
      assert.equal(budget(db, start, kind).hold, "");
      use(db, kind, kind, 100);
    }
    assert.equal(budget(db, start, "insight").hold, "사용량 미확인");
    assert.throws(() => db.charge("next", "insight", "one", today), /unsettled call/);
    db.close();
  });
}
test("unknown search usage stops all pools until the next UTC day", () => {
  const db = journal(":memory:");
  db.charge("s", "search", "one", today);
  db.settle("s", {});
  for (const kind of ["market", "counter", "search", "update", "insight"]) {
    assert.throws(() => db.charge("x", kind, "one", today), /unsettled call/);
    assert.equal(budget(db, start, kind).hold, "사용량 미확인");
  }
  db.charge("tomorrow", "counter", "one", "2026-12-24");
  db.close();
});
test("update and insight draw from the same research pool only", () => {
  const db = journal(":memory:");
  use(db, "a", "update", 140000);
  use(db, "b", "insight", 4000);
  assert.throws(() => db.charge("c", "search", "one", today), /daily budget/);
  use(db, "counter", "counter", 19000);
  use(db, "m", "market", 255439);
  db.close();
});
