import assert from "node:assert/strict";
import test from "node:test";
import { assess } from "./market/signals.mjs";
import { journal } from "./memory/journal.mjs";
import { renderOps } from "./ops/brief.mjs";
import { claim, decide, end, plan, sessions, start } from "./ops/plan.mjs";
import { runSlot } from "./ops/worker.mjs";

const slots = plan();
test("pilot uses ten NYSE sessions, early close and two holidays, with the opening scan already done", () => {
  assert.equal(sessions.length, 10);
  assert.equal(slots.filter((x) => x.kind === "심층 조사").length, 10);
  assert.equal(slots.filter((x) => x.kind === "주간 탐색").length, 2);
  assert.equal(
    slots.find((x) => x.kind === "심층 조사" && x.due.startsWith("2026-12-24")).due,
    "2026-12-24T18:45:00.000Z",
  );
  for (const day of ["2026-12-25", "2027-01-01"])
    assert.ok(
      slots
        .filter((x) => x.due.startsWith(day) && x.due.slice(11, 13) >= "05")
        .every((x) => x.kind === "휴장·시간외"),
    );
  const event = plan([{ time: "2026-12-24T08:30:00-05:00" }]);
  assert.ok(event.some((x) => x.due.includes("12-24T13:25:00") && x.kind === "발표 전"));
  assert.equal(event.filter((x) => x.kind === "발표 후").length, 2);
  assert.ok(event.every((x) => x.due <= end && x.due >= start));
});
test("overlap, a sleeping Mac and stale workers cannot replay old slots", () => {
  const db = journal(":memory:");
  assert.ok(claim(db, "pulse", start, slots));
  assert.ok(!claim(db, "pulse", start, slots));
  const now = "2026-12-23T15:00:20.000Z";
  assert.equal(claim(db, "pulse", now, slots).due, "2026-12-23T15:00:00.000Z");
  assert.equal(db.get("select count(*) n from operations where state='중단'").n, 1);
  assert.equal(db.get("select count(*) n from operations where state='누락'").n, 1);
  assert.equal(claim(db, "research", "2027-01-08T15:00:00.000Z", slots), undefined);
  db.close();
});
test("a large market scan leaves the feed and separate research allowance intact", () => {
  const db = journal(":memory:");
  db.charge("one", "market", "t", start.slice(0, 10));
  db.settle("one", { receipt: { usage: { input: 165000, output: 200 } } });
  const at = "2026-12-23T21:45:00.000Z";
  const fail = () => assert.fail("model should not run");
  assert.equal(runSlot(db, "research", at, fail, () => at).state, "보류");
  assert.equal(runSlot(db, "research", at, fail), undefined);
  const result = runSlot(
    db,
    "pulse",
    start,
    () => {
      db.run(
        "INSERT INTO pulses VALUES(?,?)",
        start,
        JSON.stringify({
          cut: start,
          changes: [],
          risks: [],
          gaps: ["중요 기사 수집 실패"],
          leads: [],
          calendar: [],
        }),
      );
      return "";
    },
    () => start,
  );
  assert.equal(result.state, "수집 장애");
  assert.match(renderOps(db, at), /시장 탐색.*165,200.*조사.*144,000.*반론.*16,000.*호출 전 기준/);
  assert.equal(runSlot(db, "pulse", start, fail), undefined);
  db.close();
});
test("fresh P1 lead, urgent path review, and withdrawn lead are handled separately", () => {
  const db = journal(":memory:");
  const when = "2026-12-24T18:45:00.000Z";
  const task = { kind: "심층 조사", due: when };
  db.run("INSERT INTO signals VALUES('a','source',NULL,?,0,'{}')", when);
  const pulse = {
    cut: when,
    leads: [{ id: "a", available: when, incident: { url: "https://example.org/article" } }],
  };
  const next = () => decide(db, task, when, pulse);
  assert.equal(next().file, "run.mjs");
  db.run("INSERT INTO signals VALUES('b','source','a',?,0,'{}')", when);
  assert.equal(next().hold, "조사 후보 없음");
  db.run("INSERT INTO paths VALUES('x','X','issuer','product',?,'{}')", when);
  db.queue("hot", "x", "deep", {}, 90);
  pulse.leads[0].id = "b";
  assert.equal(next().file, "watch.mjs");
  db.close();
});
test("a generic surprise is distinct from an unexpected rate decision", () => {
  const risk = (title) => assess({ title, source: "feed", url: "", time: start }).risk;
  assert.equal(risk("Surprise, Succession, Final Stock Pick"), 1);
  assert.equal(risk("Unexpected central bank rate hike"), 2);
});
test("a scheduled market scan uses one job and preserves the concurrent feed slot", () => {
  const db = journal(":memory:");
  const now = "2026-12-24T13:15:09.000Z";
  const calls = [];
  const result = runSlot(
    db,
    "research",
    now,
    (file, args) => {
      calls.push([file, args]);
      assert.ok(claim(db, "pulse", now, slots));
      return "로그인 필요";
    },
    () => now,
  );
  assert.equal(result.state, "실패");
  assert.equal(
    runSlot(db, "research", now, () => assert.fail("no retry until a new slot")),
    undefined,
  );
  assert.deepEqual(calls, [["market.mjs", ["--online"]]]);
  const history = db.get("SELECT details FROM operations WHERE lane='research' AND state='실패'");
  assert.equal(JSON.parse(history.details).error, "로그인 필요");
  db.close();
});
test("the pilot ends without replaying work even after a long sleep", () => {
  const db = journal(":memory:");
  const after = "2027-01-07T22:31:00.000Z";
  for (const lane of ["pulse", "research"]) {
    assert.equal(
      runSlot(db, lane, after, () => assert.fail("expired pilot must not call out")),
      undefined,
    );
  }
  assert.equal(db.get("select count(*) n from operations where state='누락'").n, slots.length);
  assert.match(renderOps(db, after), /시험 기간 종료/);
  db.close();
});
