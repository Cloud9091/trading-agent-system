import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { journal } from "./memory/journal.mjs";
import { optionalBudget, start } from "./ops/plan.mjs";
import { runSlot } from "./ops/worker.mjs";
import { resolveExecution, localPath, checkDatabase } from "./runtime/execution.mjs";
import { publishPages } from "./dashboard/pages.mjs";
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
test("budget reserve and unknown receipts defer only extra investigation", () => {
  const db = journal(":memory:");
  assert.equal(optionalBudget(db, start, { estimate: 70000, reserve: 100000 }), "운영 예산 우선");
  assert.equal(optionalBudget(db, start, { estimate: 70000, reserve: 20000 }), "");
  db.charge("x", "market", "market", start.slice(0, 10));
  assert.equal(optionalBudget(db, start, { estimate: 1 }), "사용량 미확인");
  db.settle("x", {
    receipt: { usage: { input_tokens: 150000, output_tokens: 10 }, searches: 6, searchControl: "observed" },
  });
  assert.equal(optionalBudget(db, start, { estimate: 10000 }), "운영 예산 우선");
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
