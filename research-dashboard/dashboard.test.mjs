import assert from "node:assert/strict";
import { test } from "node:test";
import { clean, introduce, retrace } from "./intros.mjs";
import { evaluate } from "./outcomes.mjs";
import { check } from "./publish.mjs";
import { counts, readG16, rehearsals, schedule } from "./readers/g16.mjs";
import { render, safeUrl } from "./view.mjs";

const now = Date.parse("2026-12-28T13:10:00Z");
const id = "g16-discovery";
// The archive keeps growing, so start every test from the state before the first official day.
const archive = readG16({ now });
const fixture = {
  ...archive,
  days: schedule([], now),
  rounds: archive.rounds.filter((r) => !r.official),
};
const generate = (x) => render({ [id]: x });
test("scheduled days exclude manual checks and failures", () => {
  const dates = ["2026-12-29", "2026-12-30", "2026-12-31"];
  const states = (t, log = []) => schedule(log, Date.parse(t), dates).map((x) => x.state);
  assert.deepEqual(states("2026-12-30T07:29:00+09:00"), ["예정", "예정", "예정"]);
  assert.deepEqual(states("2026-12-30T07:30:00+09:00"), ["결과 대기", "예정", "예정"]);
  assert.deepEqual(states("2026-12-31T08:30:00+09:00"), ["기록 없음", "결과 대기", "예정"]);
  const log = dates.map((session, i) => ({ session, state: ["완료", "실패", "한도 보호로 건너뜀"][i] }));
  assert.deepEqual(states("2027-01-02T08:30:00+09:00", log), ["완료", "실패", "건너뜀"]);
});
test("trial count, dates, archive and references are rendered without private inputs", () => {
  const html = generate(fixture);
  assert.match(html, /g15-control/);
  assert.match(html, /check-20261228120151294/);
  assert.match(html, /JBHT/);
  // The headline counts what the reader gets, not what one lane found.
  const last = fixture.rounds.findLast((r) => r.selected.length);
  assert.ok(html.includes("새로 소개하는 기업 " + last.selected.length + "곳"));
  assert.match(html, /후보 \d+곳 → 심층 조사 \d+곳/);
  assert.doesNotMatch(html, /곳을 발굴했고/);
  assert.doesNotMatch(html, /undefined|NaN|토큰|\.sqlite|\/Users\/|\.jsonl/);
  check(html);
});
test("public page refuses secrets, account identifiers, embedded script and query strings", () => {
  const html = generate(fixture);
  for (const v of [
    "TOKEN@sample.org",
    "ghp_123456789012345",
    "/Users/path/",
    "<script>bad</script>",
    '<a href="https://example.com/?id=x">',
  ])
    assert.throws(() => check(html + v + "</html>"));
  assert.throws(() => check(html, ["JBHT"]));
  for (const url of [
    "https://a.com/?query=secret",
    "https://x.com/a",
    "https://user:a@host.net",
    "javascript:eval()",
    "http://localhost",
  ])
    assert.equal(safeUrl(url), "");
});
test("same ticker in multiple hypotheses counts once, A-prime cannot claim downstream credit", () => {
  const r = {
    active: ["explore", "again"],
    leads: [
      { lane: "explore", symbol: "ABC" },
      { lane: "explore", symbol: "ABC" },
      { lane: "again", symbol: "ABC" },
    ],
    studied: ["ABC"],
    selected: [{ symbol: "ABC" }],
  };
  const [a, b] = counts(r, [{ leads: [{ lane: "again", symbol: "ABC" }] }]);
  assert.deepEqual(a.only, ["ABC"]);
  assert.equal(a.newcomers.length, 1);
  assert.equal(b.selected.length, 0);
  assert.equal(b.only.length, 0);
});
test("mock first official round, partial next round, and code change", () => {
  const data = structuredClone(fixture);
  for (const [i, day] of data.days.slice(0, 2).entries()) {
    day.state = i ? "부분 완료" : "완료";
    day.version = "v" + i;
    const r = structuredClone(data.rounds.at(-1));
    r.id = day.day;
    r.official = true;
    r.partial = !!i;
    r.round = day.day + "T22:30:00Z";
    data.rounds.push(r);
  }
  const html = generate(data);
  check(html);
  assert.match(html, /1 \/ 10일 완료/);
  assert.match(html, /분석 코드 변경/);
  assert.match(html, /비교 가능한 1회/);
  assert.match(html, /href="#g16-discovery\/2026-12-29"/);
});
test("21 and 63 sessions use same dates, no premature returns", () => {
  const days = Array.from({ length: 66 }, (_, i) =>
    new Date(Date.UTC(2026, 11, 29 + i)).toISOString().slice(0, 10),
  );
  const leads = [{ symbol: "AA", at: "2026-12-29T22:30:00Z", controls: ["B", "C", "D", "E", "F"] }];
  const series = (n) => Object.fromEntries(days.map((d, i) => [d, i === 0 ? 1000 : 100 + n * (i - 1)]));
  const bars = {
    AA: series(2),
    SPY: series(1),
    B: series(0),
    C: series(0),
    D: series(0),
    E: series(0),
    F: series(0),
  };
  assert.deepEqual(evaluate(leads, bars)[0], ["AA", "21일", "+42.0%", "+21.0%p", "+42.0%p"]);
  assert.equal(evaluate(leads, bars)[1][2], "+126.0%");
  delete bars.B;
  assert.equal(evaluate(leads, bars)[0][4], "자료 부족");
  assert.deepEqual(evaluate(leads, { SPY: {} }), []);
});
test("only completed scheduled rehearsals with a saved briefing appear once, outside official counts", () => {
  const round = "2026-12-28T22:30:03.300Z";
  const row = { session: "2026-12-28", rehearsal: true, state: "완료", round };
  const available = [round];
  const invalid = [
    { ...row, rehearsal: false },
    { ...row, state: "실패" },
    { ...row, state: "건너뜀" },
    { ...row, round: "2026-12-28T22:35:00Z" },
  ];
  assert.deepEqual(rehearsals(invalid, available), []);
  assert.deepEqual(rehearsals([row, row, ...invalid], available), [
    { day: row.session, round, rehearsal: true },
  ]);
  assert.equal(schedule([row], Date.parse(round), [row.session])[0].state, "결과 대기");
  const data = structuredClone(fixture);
  data.rounds = data.rounds.filter((r) => !r.official && !r.rehearsal);
  const demo = {
    ...data.rounds.at(-1),
    round,
    day: row.session,
    id: "rehearsal-" + row.session,
    rehearsal: true,
    official: false,
  };
  data.rounds.push(demo);
  const html = generate(data);
  assert.match(html, /<select[^>]*><option value="rehearsal-2026-12-28">12.29 07:30 예행/);
  assert.match(html, /예약 예행 완료 · 정식 집계에서 제외/);
  assert.match(html, /0 \/ 10일 완료/);
  check(html);
});

test("introductions come from a finished round, are asked for once, and stay above the hypotheses", async () => {
  const card = (symbol) => ({
    symbol,
    name: "가나다",
    what: "검사 부품을 만드는 회사",
    why: "새 고객이 제품을 채택했다.",
    chance: "주문이 이어지면 매출이 늘 수 있다.",
    risk: "기존 고객의 주문이 줄 수 있다.",
  });
  const data = structuredClone(fixture);
  const round = data.rounds.at(-1);
  const manual = { ...structuredClone(round), official: false, rehearsal: false };
  Object.assign(round, { id: "2026-12-29", official: true });
  const symbols = round.about.map((x) => x.symbol);
  assert.deepEqual(symbols, [...new Set([...round.selected, ...round.watching].map((x) => x.symbol))]);
  let calls = 0;
  const run = async (_, __, options) => {
    calls++;
    assert.equal(options.web, false);
    return { answer: { companies: symbols.map(card) } };
  };
  const saved = {};
  await introduce([manual], saved, { run });
  assert.equal(calls, 0);
  await introduce([round], saved, { run });
  await introduce([round], saved, { run });
  assert.equal(calls, 1);
  round.intros = saved[round.id].companies;
  const html = generate(data);
  assert.ok(html.indexOf("어떤 회사인가") > 0);
  assert.ok(html.indexOf("검사 부품을 만드는 회사") < html.lastIndexOf("투자 가설 <em>"));
  check(html);

  const broken = {};
  for (let i = 0; i < 5; i++)
    await introduce([round], broken, {
      run: async () => {
        calls++;
        throw Error("Codex quota");
      },
    }).catch(() => {});
  assert.equal(calls, 4);
  assert.equal(broken[round.id].companies, undefined);
  assert.throws(() => clean({ companies: [] }, ["ABC"]));
  assert.throws(() => clean({ companies: [{ ...card("ABC"), why: "https://a.com" }] }, ["ABC"]));
  assert.throws(() => clean({ companies: [{ ...card("ABC"), what: "가".repeat(61) }] }, ["ABC"]));
});

test("every studied company gets one line on how it got there, without touching its introduction", async () => {
  const data = structuredClone(fixture);
  const round = data.rounds.at(-1);
  Object.assign(round, { id: "2026-12-29", official: true });
  const studied = [...round.selected, ...round.watching, ...round.held].map((x) => x.symbol);
  assert.ok(round.held.length);
  assert.deepEqual(
    round.steps.map((x) => x.symbol),
    studied,
  );
  assert.ok(round.steps.every((x) => x.picked && x.outcome));
  const path = "새 고객이 늘어 조사했지만, 이익 근거가 약해 보류했다.";
  const saved = { [round.id]: { tries: 1, companies: { KEEP: {} } } };
  let calls = 0;
  const run = async () => {
    calls++;
    return { answer: { companies: studied.map((symbol) => ({ symbol, name: "가나다", path })) } };
  };
  await retrace([round], saved, { run });
  await retrace([round], saved, { run });
  assert.equal(calls, 1);
  assert.deepEqual(saved[round.id].companies, { KEEP: {} });
  round.paths = saved[round.id].paths;
  const html = generate(data);
  assert.match(html, /조사했지만 보류한 기업/);
  assert.match(html, /에서 찾음\. 새 고객이 늘어/);
  assert.doesNotMatch(html, /undefined/);
  check(html);
});
