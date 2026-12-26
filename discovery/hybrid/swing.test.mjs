import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { init, put } from "./experts/db.mjs";
import { selection } from "./runtime/config.mjs";
import { open } from "./swing/db.mjs";
import { feedback, firstBar, grade, report } from "./swing/grade.mjs";
import { observed } from "./swing/inputs.mjs";
import { ingest, slots, task, tick } from "./swing/ops.mjs";
import { weeklyPair } from "./swing/pairs.mjs";
import { augment, investigate, publishIndependent, remember } from "./swing/pipeline.mjs";
import { memory } from "./swing/rank.mjs";
import { trackIncidents } from "./swing/regime.mjs";
import { cleanSources, publicForm } from "./swing/research.mjs";
import { close, session, settled } from "./swing/tape.mjs";
import { render } from "./swing/view.mjs";

const cut = "2026-06-02T12:15:00.000Z",
  issued = "2026-06-02T12:19:00.000Z",
  clock = () => issued;
const config = { sources: [] };
const source = {
  id: "N1",
  day: "2026-06-01",
  time: "",
  url: "https://example.org/public",
  fact: "두 번째 구매 심사",
  quote: "consider an additional independent supplier",
};
const fresh = {
  symbol: "ABCD",
  company: "기업 B",
  theme: "공급 부족",
  driver: "납품",
  cycle: "첫 심사",
  route: "follower",
  status: "new",
  leader: "ZZZ",
  alternative: "인증 접근이 쉬운 장점",
  mechanism: "수요 증가로 물량 추가 가능",
  whyNow: "두 번째 공급자 심사",
  whyBehind: "보호예수 후 하락",
  catalyst: "신규 계약 협상",
  checkDay: "2026-06-03",
  rotation: "발표 대기",
  growth: "반복 구매 대기",
  invalidate: "인증 탈락 확인",
  uncertainty: "아직 미확정",
  change: "신규 심사",
  reasons: ["N1"],
};
const incident = {
  key: "demand",
  scope: "industry",
  subject: "수요",
  symbols: ["ABCD"],
  state: "suspected",
  cause: "신기술",
  evidence: "보도",
  next: "확인",
  reasons: ["N1"],
};
const answer = {
  headline: "독립 발굴",
  expectation: "채택 가속",
  challenge: "대체재",
  sources: [source],
  ideas: [fresh],
  risks: [incident],
  calendar: [],
  gaps: [],
};
const receipt = {
  provider: selection().provider,
  experiment: selection().experiment,
  usage: { input_tokens: 5, output_tokens: 7 },
  searches: 1,
};
const mock = async (_prompt, schema, _opts) => ({ answer: schema.parse(answer), receipt });
function setup(t, file = ":memory:") {
  const db = open(file);
  t.after(() => db.close());
  return db;
}
function home(t) {
  const dir = mkdtempSync(join(tmpdir(), "swing-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const issue = (db, a = answer, at = issued) =>
  publishIndependent(
    db,
    at === issued ? cut : at,
    { answer: a, receipt },
    { clock: () => at, config, verified: [{ ...source, proof: { status: "match" } }] },
  );
test("unprompted market, no experts, cached retry, observation unaffected by a data gap", async (t) => {
  const db = setup(t);
  const run = async (prompt, schema, opts) => {
    assert(opts.web);
    assert(!prompt.includes("ABCD"));
    return mock(prompt, schema, opts);
  };
  const a = await investigate(db, cut, { run });
  assert.deepEqual(await investigate(db, cut, { run }), a);
  const c = await issue(db, a.answer);
  await issue(db);
  assert.equal(c.market.state, "unknown");
  assert.equal(c.arms.I.top.length, 1);
  assert.equal(db.get("SELECT COUNT(*) n FROM swing_runs").n, 1);
  assert.equal(db.get("SELECT COUNT(*) n FROM swing_marks").n, 5);
  assert.equal(db.get("SELECT COUNT(*) n FROM calls").n, 1);
  assert.equal((await augment(db, c, { input: { claims: [] }, clock })).arms.S, undefined);
  assert.throws(() => publicForm.parse({ ...answer, order: "sell" }));
});
test("early close, holiday, DST, expired research and single slot retries", async (t) => {
  assert.equal(close("2026-12-24"), 780);
  assert.equal(close("2026-12-25"), 0);
  assert.equal(settled("2026-12-26T04:00Z"), "2026-12-24");
  assert.equal(session(cut).minute, 495);
  assert.equal(session("2027-01-07T13:15Z").minute, 495);
  assert.deepEqual(slots("2027-01-07T22:00Z", { until: "2027-01-06" }), [["mark", "2027-01-07"]]);
  const db = setup(t),
    seen = [];
  await tick(db, cut, {}, async (_d, k) => seen.push(k));
  await tick(db, cut, {}, async (_d, k) => seen.push(k));
  assert.deepEqual(seen, ["online", "watch"]);
});
test("source dates, private URLs, duplicate citations, insufficient claims and empty slate", async (t) => {
  const db = setup(t);
  const bad = [
    { ...source, day: "2026-06-03" },
    { ...source, time: "2026-06-02T14:30Z" },
    { ...source, url: "https://x.com/test" },
    source,
    source,
  ];
  assert.equal(cleanSources({ sources: bad }, cut, config).length, 1);
  const c = await issue(db, {
    ...answer,
    ideas: [
      { ...fresh, reasons: ["E5"] },
      { ...fresh, symbol: "X", catalyst: "" },
    ],
  });
  assert.equal(c.arms.I.top.length, 0);
  assert.match(render(c), /올릴 기회가 없습니다/);
});
test("same event grouped, no sector gate, different cycle allowed, same thesis changes preserved", async (t) => {
  const db = setup(t);
  const ideas = [fresh, { ...fresh, symbol: "MNO" }, { ...fresh, symbol: "ZYX", theme: "다른 산업" }];
  const c = await issue(db, { ...answer, ideas });
  assert.equal(c.arms.I.top.length, 2);
  assert.equal(c.arms.I.all.length, 3);
  const second = { ...answer, ideas: [{ ...fresh, status: "rejected", change: "인증 탈락" }] };
  const v = await issue(db, second, "2026-06-03T12:00:00.000Z");
  assert.equal(v.arms.I.top.length, 0);
  assert.equal(v.arms.I.withdrawals.length, 1);
  assert.equal(memory(db, "I", issued).find((x) => x.symbol === "ABCD").status, "new");
  assert.equal(memory(db, "I", v.issued).find((x) => x.symbol === "ABCD").first, issued);
  assert.equal(db.get("SELECT COUNT(*) n FROM swing_revisions").n, 4);
});
test("private comparison isolated from future independent memory, calendar and HTML", async (t) => {
  const db = setup(t),
    c = await issue(db),
    prompts = [];
  const input = { claims: [{ id: "E1", text: "PRIVATE_TEST", revision: "foo" }] };
  const run = async (p, s, o) => {
    assert.equal(o.web, false);
    prompts.push(p);
    const has = p.includes("PRIVATE_TEST");
    const x = has
      ? { ...fresh, symbol: "HIDE", theme: "private", company: "<script>bad()</script>", reasons: ["E1"] }
      : fresh;
    return {
      answer: s.parse({ headline: has ? "PRIVATE_TEST" : "공개", ideas: [x], risks: [], gaps: [] }),
      receipt,
    };
  };
  const card = await augment(db, c, { paired: true, run, input, clock, config });
  assert.equal(prompts.length, 3);
  assert(!prompts[0].includes("PRIVATE_TEST"));
  assert.equal(card.comparison.onlyP[0].symbol, "HIDE");
  assert(!JSON.stringify(remember(db, "I", "9999")).includes("HIDE"));
  assert(!/PRIVATE_TEST|HIDE|<form|<script>/.test(render(card)));
  assert.match(render(card, { panel: "" }), /HIDE/);
  assert(!render(card, { panel: "" }).includes("<script>bad()"));
});
test("existing source clock, revoked permission, redaction and weekly matched pair", async (t) => {
  const file = join(home(t), "before.sqlite"),
    db = setup(t, file);
  init(db);
  for (const [source, id, time, restricted] of [
    ["x:demo", "p", cut, false],
    ["x:demo", "q", issued, false],
    ["community:demo", "r", cut, true],
  ]) {
    put(db, source, { id, published: time, received: time, text: "@demo comment on ABCD", restricted }, time);
  }
  const input = observed(cut, { sources: ["x:demo", "community:demo"] }, file);
  assert.equal(input.claims.length, 1);
  assert(!input.claims[0].text.includes("demo"));
  const c = await issue(db);
  const pair = await weeklyPair(db, issued, c, input, {
    run: async (_p, s, _o) => ({
      answer: s.parse({ headline: "동일", ideas: [fresh], risks: [], gaps: [] }),
      receipt,
    }),
  });
  assert.equal(pair.changes.common.length, 1);
});
test("feedback import is private, rejects missing fill price, duplicate import is inert", async (t) => {
  const db = setup(t),
    c = await issue(db),
    file = join(home(t), "notes.json");
  assert.throws(() => feedback(db, c.id, "ABCD", "매수"));
  writeFileSync(
    file,
    JSON.stringify([{ id: c.id, at: issued, symbol: "ABCD", action: "관심", note: "hello" }]),
  );
  assert.equal(ingest(db, file), 1);
  assert.equal(ingest(db, file), 0);
  assert(!render(c).includes("hello"));
});
test("rebound alone does not resolve a shock and a different risk remains active", (t) => {
  const db = setup(t);
  const a = trackIncidents([], [incident, { ...incident, key: "other" }], db, "2026-06-01");
  const b = trackIncidents(a, [{ ...incident, state: "resolved", reasons: ["E1"] }], db, "2026-06-02");
  assert.equal(b[0].state, "suspected");
  const c = trackIncidents(b, [{ ...incident, state: "resolved", checked: true }], db, "2026-06-04");
  assert.equal(c[0].state, "resolved");
  assert.equal(c[1].state, "suspected");
});
test("after-open call waits for next open, five horizons and partial data", async (t) => {
  const db = setup(t);
  const dates = ["2026-06-02", "2026-06-03", "2026-06-04", "2026-06-05", "2026-06-08", "2026-06-09"];
  const v = await issue(
    db,
    { ...answer, ideas: [fresh, { ...fresh, symbol: "MISS", theme: "별도" }] },
    "2026-06-02T15:15:00.000Z",
  );
  assert.equal(
    firstBar(
      dates.map((day) => ({ day })),
      v.issued,
    ),
    1,
  );
  for (const [i, day] of dates.entries())
    for (const symbol of ["SPY", "ABCD"]) {
      db.run(
        "INSERT INTO swing_tape VALUES(?,?,?)",
        symbol,
        day,
        JSON.stringify({ day, open: i ? 100 : 40, close: symbol === "SPY" ? 100 : 100 + i, turnover: 500 }),
      );
    }
  assert.equal(grade(db, "2026-06-09T12:00:00Z"), 0);
  assert.equal(grade(db, "2026-06-09T22:00:00Z"), 1);
  const marks = db.all("SELECT * FROM swing_marks WHERE horizon=5 ORDER BY symbol");
  assert.equal(JSON.parse(marks[0].body).start, "2026-06-03");
  assert(Math.abs(JSON.parse(marks[0].body).net - 0.05) < 1e-6);
  assert.equal(marks[1].status, "gap");
  assert.equal(report(db).records[0].hits, null);
});
test("configured research service reaches both swing search and non-search review without a fallback", (t) => {
  const dir = home(t);
  for (const provider of ["claude", "gemini"]) {
    writeFileSync(join(dir, "config.json"), JSON.stringify({ discovery: { provider } }));
    const code = `
 import {open} from './swing/db.mjs'
 import {investigate} from './swing/pipeline.mjs'
 import {request,privateForm} from './swing/research.mjs'
 import {selection} from './runtime/config.mjs'
 import assert from 'node:assert/strict'
 const db=open(':memory:')
 const provider=${JSON.stringify(provider)}
 const fake=${JSON.stringify(answer)}
 let n=0
 globalThis.fetch=async(url,options)=>{
 n++
 const web=n===1,req=JSON.parse(options.body)
 assert.equal(Boolean(req.tools),web)
 assert.equal(req.model,selection().model)
 assert(!options.body.includes("mock-provider-secret"))
 const text=JSON.stringify(web?fake:{headline:'test',ideas:[],risks:[],gaps:[]})
 if(provider==='claude'){
 assert.equal(new URL(url).hostname,'api.anthropic.com')
 assert.equal(options.headers['x-api-key'],process.env.ANTHROPIC_API_KEY)
 return Response.json({stop_reason:'end_turn',usage:{input_tokens:4,output_tokens:9},content:[...(web?[{type:'web_search_tool_result',content:[{type:'web_search_result'}]}]:[]),{type:'text',text}]})
 }
 assert.equal(new URL(url).hostname,'generativelanguage.googleapis.com')
 assert.equal(options.headers['x-goog-api-key'],process.env.GEMINI_API_KEY)
 return Response.json({status:'completed',usage:{total_input_tokens:4,total_tokens:13},steps:[...(web?[{type:'google_search_result',result:[{}]}]:[]),{type:'model_output',content:[{type:'text',text}]}]})
 }
 const x=await investigate(db,'${cut}')
 assert.equal(x.receipt.provider,provider)
 const y=await request(db,'insight','${cut}','No web')
 assert.equal(x.receipt.experiment,y.receipt.experiment)
 assert.equal(n,2)
 assert.equal(db.get("select count(*) n from calls where status='ok'").n,2)
 db.close()`;
    execFileSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", code], {
      cwd: new URL(".", import.meta.url),
      env: {
        PATH: process.env.PATH,
        HOME: dir,
        TRADINGAGENTS_HOME: dir,
        ANTHROPIC_API_KEY: "mock-provider-secret-claude",
        GEMINI_API_KEY: "mock-provider-secret-gemini",
      },
    });
  }
});

test("21-day observations include empty slates, isolate out-of-universe names and preserve benchmark gaps", async (t) => {
  const db = setup(t);
  const names = ["AA", "BB", "CC", "DD", "EE", "FF", "GG", "HH", "II", "JJ"];
  const { close } = await import("./swing/tape.mjs");
  const days = [];
  for (let i = -120; i < 42; i++) {
    const day = new Date(Date.parse("2026-06-02") + i * 86400000).toISOString().slice(0, 10);
    if (close(day)) days.push(day);
  }
  const start = days.indexOf("2026-06-02");
  function bars(names) {
    for (const [n, symbol] of names.entries()) {
      for (const [i, day] of days.entries()) {
        const jump = i >= start && symbol === "AA";
        const value = jump ? 130 : symbol === "SPY" ? 100 : 100 + n * Math.min(i, start) * 0.1;
        db.run(
          "INSERT INTO swing_tape VALUES(?,?,?)",
          symbol,
          day,
          JSON.stringify({ day, open: jump ? 100 : value, close: value, turnover: jump ? 250 : 100 }),
        );
      }
    }
  }
  bars([...names, "SPY", "OUT"]);
  for (const [n, symbol] of [null, "AA", "OUT"].entries()) {
    const at = `2026-06-02T12:2${n}:00.000Z`;
    const card = await issue(db, { ...answer, ideas: symbol ? [{ ...fresh, symbol }] : [] }, at);
    card.screen.pool = names;
    db.run("UPDATE swing_runs SET body=? WHERE id=?", JSON.stringify(card), card.id);
  }
  const finish = `${days[start + 22]}T22:00:00.000Z`;
  const missing = days[start + 7];
  db.run("DELETE FROM swing_tape WHERE symbol='SPY' AND day=?", missing);
  grade(db, finish);
  assert.equal(db.get("SELECT count(*) n FROM swing_cohorts").n, 0);
  db.run(
    "INSERT INTO swing_tape VALUES('SPY',?,?)",
    missing,
    JSON.stringify({ day: missing, close: 100, open: 100, turnover: 100 }),
  );
  grade(db, finish);
  const results = report(db);
  assert.deepEqual(
    results.records.map((x) => x.hits),
    [0, 1, null],
  );
  assert.equal(results.records[0].top, 0);
  assert.equal(results.records[2].topNet, 0);
  assert.equal(results.misses.filter((x) => x.symbol === "AA").length, 2);
  assert.equal(grade(db, finish), 0);
});

test("a first internal observation and first top publication can be different days", async (t) => {
  const db = setup(t);
  const ideas = Array.from({ length: 7 }, (_, i) => ({
    ...fresh,
    symbol: ["AA", "BB", "CC", "DD", "EE", "FF", "GG"][i],
    theme: `test${i}`,
  }));
  const day1 = await issue(db, { ...answer, ideas });
  const day2 = await issue(db, { ...answer, ideas: [ideas[6], ideas[1]] }, "2026-06-03T12:20:00.000Z");
  const a = day1.arms.I.all.find((x) => x.symbol === "GG");
  const b = day2.arms.I.all.find((x) => x.symbol === "GG");
  assert.equal(a.firstShown, null);
  assert.equal(a.first, b.first);
  assert.equal(b.firstShown, day2.issued);
  assert.equal(report(db).records[1].newTop, 1);
  assert.match(render(day2), /최초 판단/);
});

test("different news sources can support an incident, unverified easing cannot close it", (t) => {
  const db = setup(t);
  const active = trackIncidents([], [{ ...incident, state: "confirmed" }], db, "2026-06-02");
  const pending = trackIncidents(
    active,
    [{ ...incident, state: "easing", checked: false }],
    db,
    "2026-06-03",
  );
  const easing = trackIncidents(pending, [{ ...incident, state: "easing", checked: true }], db, "2026-06-04");
  assert.equal(pending[0].state, "confirmed");
  assert.equal(easing[0].state, "easing");
  assert.equal(easing[0].first, "2026-06-02");
});

test("two scheduled days from open to close preserve the morning idea, use independent follow-up and resume once", async (t) => {
  const db = setup(t);
  let time = cut;
  const charge = db.charge;
  // Only the test journal uses a simulated UTC date.
  db.charge = (...args) => charge(...args, time.slice(0, 10));
  const questions = [],
    written = [];
  const run = async (p, s, o) => {
    questions.push(p);
    assert(o.web);
    const change =
      questions.length === 1
        ? fresh
        : { ...fresh, status: "strengthened", change: "공급 심사 통과, 반복 주문은 미확인" };
    return { answer: s.parse({ ...answer, ideas: [change] }), receipt };
  };
  const options = {
    clock: () => time,
    verified: [source],
    run,
    load: async (_s, day) => [{ day, close: 105, open: 102, turnover: 100 }],
    observe: (at) => ({ observed: at, news: [], claims: [] }),
    write: (_d, msg) => written.push(msg),
  };
  const work = (d, k, at) => task(d, k, at, options);
  const fire = async (at) => {
    time = at;
    return tick(db, time, { until: "2026-06-03" }, work);
  };
  const start = await fire(cut);
  assert.equal(start[0].shown, 1);
  assert.equal(start[0].state, "새 전문가 단서 없음");
  assert.deepEqual(await fire(cut), []);
  const midday = await fire("2026-06-02T16:00:00.000Z");
  assert.deepEqual(
    midday.map((x) => x.kind),
    ["watch"],
  );
  const after = await fire("2026-06-02T20:45:00.000Z");
  assert.deepEqual(
    after.map((x) => x.kind),
    ["mark", "follow", "watch"],
  );
  assert(!after.some((x) => x.error));
  assert(questions[1].includes(fresh.catalyst));
  const day2 = await fire("2026-06-03T12:15:00.000Z");
  assert(!day2.some((x) => x.error));
  assert(questions[2].includes("strengthened"));
  assert.equal(memory(db, "I", cut)[0].status, "new");
  assert.equal(memory(db, "I", time)[0].first, cut);
  assert.equal(memory(db, "I", time)[0].status, "strengthened");
  assert.equal(db.get("SELECT count(*) n FROM swing_runs").n, 3);
  assert.equal(db.get("SELECT count(*) n FROM swing_marks").n, 15);
  assert.equal(questions.length, 3);
  assert(written.length > 4);
  assert.deepEqual(await fire("2026-06-04T12:15:00.000Z"), []);
});

test("the first successful local delivery starts the clock even if the research finished before the bell", async (t) => {
  const db = setup(t);
  const card = await issue(db);
  card.localDelivery = true;
  db.run("UPDATE swing_runs SET body=? WHERE id=?", JSON.stringify(card), card.id);
  for (const day of ["2026-06-02", "2026-06-03", "2026-06-04", "2026-06-05", "2026-06-08", "2026-06-09"]) {
    for (const s of ["SPY", "ABCD"])
      db.run("INSERT INTO swing_tape VALUES(?,?,?)", s, day, JSON.stringify({ day, open: 100, close: 102 }));
  }
  const later = "2026-06-09T23:00:00.000Z";
  assert.equal(grade(db, later), 0);
  assert.equal(report(db).records.length, 0);
  db.run("INSERT INTO swing_delivery VALUES(?,'I',?)", card.id, "2026-06-02T14:00:00.000Z");
  assert.equal(grade(db, later), 1);
  assert.equal(report(db).outcomes[0].start, "2026-06-03");
  assert.equal(report(db).records[0].fixed, false);
});
