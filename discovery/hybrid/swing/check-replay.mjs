// Historical reconstruction of two dated statements from the first trial.
// Never called by production. Does not measure out-of-sample model skill.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { folder, open } from "./db.mjs";
import { nextFocus } from "./ops.mjs";
import { publishIndependent, remember } from "./pipeline.mjs";
import { memory } from "./rank.mjs";
import { render } from "./view.mjs";

const source = new DatabaseSync(new URL("swing.sqlite", folder), { readOnly: true });
const trial = JSON.parse(source.prepare("SELECT body FROM swing_runs ORDER BY issued LIMIT 1").get().body);
const target = trial.arms.I.all.find((x) => x.symbol === "GILD");
assert(target, "Expected initial Dec 26 research snapshot");
const docs = trial.sources
  .filter((x) => target.reasons.includes(x.id))
  .sort((a, b) => a.day.localeCompare(b.day));
assert.deepEqual(
  docs.map((x) => x.day),
  ["2026-12-21", "2026-12-22"],
);
const db = open(":memory:");
try {
  const symbols = ["GILD", "SPY"];
  const prices = source.prepare(
    "SELECT symbol,day,body FROM swing_tape WHERE symbol IN (?,?) AND day<=? ORDER BY day",
  );
  const issue = async (n) => {
    const refs = docs.slice(0, n),
      doc = refs.at(-1),
      time = `${doc.day}T23:30:00.000Z`;
    db.tx(() => {
      for (const x of prices.all(...symbols, doc.day))
        db.run("INSERT OR IGNORE INTO swing_tape VALUES(?,?,?)", x.symbol, x.day, x.body);
    });
    const idea = {
      symbol: target.symbol,
      company: target.company,
      theme: target.theme,
      driver: "상업화",
      cycle: docs[0].day,
      route: "event",
      status: n === 1 ? "new" : "maintained",
      leader: "",
      alternative: "다른 치료제와의 차이 미확인",
      mechanism: "판매 허용 이후 치료 접근성 확인",
      whyNow: doc.fact,
      whyBehind: "가격 차이 원인 미확인",
      catalyst: n === 1 ? "회사 생산 계획 공개" : "초기 상업 투약 확인",
      checkDay: n === 1 ? "2026-12-22" : "2027-01-04",
      rotation: "출시 일정",
      growth: "실제 연속 공급 여부",
      invalidate: "출시 지연이 확인되면 약화",
      uncertainty: "실제 공급과 채택 미확인",
      change: doc.fact,
      reasons: refs.map((x) => x.id),
    };
    const answer = {
      headline: doc.fact,
      expectation: "관찰",
      challenge: "상업화",
      sources: refs,
      calendar: [],
      gaps: [],
      risks: [],
      ideas: [idea],
    };
    return publishIndependent(
      db,
      time,
      { answer, receipt: { provider: "replay", experiment: "manual-dated-facts" } },
      { clock: () => time, config: { sources: [] }, verified: refs, kind: n === 1 ? "market" : "search" },
    );
  };
  const first = await issue(1);
  assert(!JSON.stringify(first).includes(docs[1].fact));
  assert.equal(nextFocus(db, "2026-12-22T13:15:00.000Z").symbol, "GILD");
  assert.equal(remember(db, "I", "2026-12-22T13:15:00.000Z")[0].catalyst, "회사 생산 계획 공개");
  const second = await issue(2);
  await issue(2);
  const a = first.arms.I.all[0],
    b = second.arms.I.all[0];
  assert.equal(b.identity, a.identity);
  assert.equal(b.firstShown, a.firstShown);
  assert.notEqual(b.revision, a.revision);
  assert.equal(memory(db, "I", first.issued)[0].catalyst, "회사 생산 계획 공개");
  assert.equal(memory(db, "I", second.issued)[0].catalyst, "초기 상업 투약 확인");
  assert.equal(db.get("SELECT COUNT(*) n FROM swing_revisions").n, 2);
  assert.equal(db.get("SELECT COUNT(*) n FROM swing_marks").n, 10);
  assert.equal(db.get("SELECT COUNT(*) n FROM calls").n, 0);
  assert(!render(second).includes("<form"));
  console.log("사후 입력 재생 · 실제 두 문서와 당시까지의 일봉 · 새 AI 호출 없음");
  console.log(
    a.symbol,
    first.day,
    a.catalyst,
    "→",
    second.day,
    b.catalyst,
    "· 최초 기록 보존 · 재실행 중복 0건",
  );
} finally {
  db.close();
  source.close();
}
