import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { ask } from "./ask.mjs";
import { brief, introduced, label, pool } from "./brief.mjs";
import { open } from "./db.mjs";
import { allowed, exploreText, leads, map, observe, register, standing, tell, trace } from "./lanes.mjs";
import { closed, company, controls, returns } from "./market.mjs";
import { apart, moves } from "./moves.mjs";
import { gain, render } from "./page.mjs";
import { calendar, due, rehearsal, sessions } from "./schedule.mjs";

const idea = (symbol, more = {}) => ({
  link: "c1",
  symbol,
  company: symbol,
  product: "p",
  role: "candidate",
  horizon: "rotation",
  path: "x",
  payer: "x",
  expected: "x",
  shift: "s",
  edge: "x",
  priced: "x",
  catalyst: "x",
  catalystDay: "",
  invalid: "x",
  evidence: [],
  ...more,
});
const chapter = (key, status = "new", belief = "b") => ({
  key,
  title: key,
  status,
  change: "c",
  belief,
  premise: "p",
  stage: "emerging",
  moved: [],
  bottlenecks: [],
  disconfirm: "d",
  nextDay: "",
  nextCheck: "",
  evidence: [],
});
const say = (answer) => async () => ({ answer, receipt: { usage: { input_tokens: 5, output_tokens: 1 } } });
const quiet = { board: async () => [], price: async () => ({ AAA: { close: 12 } }) };
const cut = "2026-12-28T09:00:00.000Z";

test("the blank lane sees only the clock and the question", () => {
  const db = open(":memory:");
  db.run("INSERT INTO stories VALUES('hidden-key','r0','t','new',?)", JSON.stringify(chapter("hidden-key")));
  const text = exploreText(cut);
  assert.ok(text.includes(cut) && !/\{\{|hidden-key/.test(text));
  assert.equal(
    text.replaceAll(cut, ""),
    exploreText("2027-01-01T00:00:00Z").replaceAll("2027-01-01T00:00:00Z", ""),
  );
});
test("no daily file touches the operating state or the private expert collector", () => {
  const dir = new URL("./", import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".mjs") && !f.includes("test")))
    assert.doesNotMatch(
      readFileSync(new URL(f, dir), "utf8"),
      /evaluation\/g13|experts\/|loadSettings|journal/,
    );
});
test("a saved answer is reused, a failure is kept and tried once more", async () => {
  const db = open(":memory:");
  let n = 0;
  const run = async () => {
    if (!n++) throw Error("Codex failed");
    return { answer: { a: 1 }, receipt: {} };
  };
  assert.deepEqual(await ask(db, "r", "explore", "q", null, { run }), { a: 1 });
  assert.deepEqual(await ask(db, "r", "explore", "q", null, { run }), { a: 1 });
  assert.equal(n, 2);
  assert.deepEqual(
    db.all("SELECT status FROM calls").map((x) => x.status),
    ["Codex failed", "ok"],
  );
  await assert.rejects(
    ask(db, "r", "story", "q", null, {
      run: async () => {
        throw Error("Codex quota");
      },
    }),
    /quota/,
  );
  assert.equal(db.all("SELECT 1 FROM calls WHERE lane='story'").length, 1);
});
test("the story lane revises its own map and keeps every version", async () => {
  const db = open(":memory:");
  const first = {
    stories: [chapter("one"), chapter("two")],
    unchanged: [],
    ideas: [idea("AAA", { link: "one" })],
    gaps: [],
  };
  await tell(db, "2026-12-28", cut, { ...quiet, run: say(first) });
  await register(db, "2026-12-28", cut, { story: first }, { facts: async () => ({ AAA: { close: 10 } }) });
  let seen;
  const second = { stories: [chapter("one", "revised", "new belief")], unchanged: [], ideas: [], gaps: [] };
  const listen = async (p) => {
    seen = p;
    return say(second)();
  };
  await tell(db, "2026-12-29", cut, { ...quiet, run: listen });
  assert.match(seen, /"key":"two"/);
  assert.match(seen, /"changePct":20/);
  const now = map(db, "2026-12-30");
  assert.deepEqual(
    now.map((s) => [s.key, s.belief]),
    [
      ["one", "new belief"],
      ["two", "b"],
    ],
  );
  assert.equal(db.all("SELECT 1 FROM stories WHERE key='one'").length, 2);
  await tell(db, "2026-12-30", cut, {
    ...quiet,
    run: say({ stories: [chapter("two", "dormant")], unchanged: [], ideas: [], gaps: [] }),
  });
  assert.deepEqual(
    map(db, "2026-12-31").map((s) => s.key),
    ["one"],
  );
});
test("registered records cannot be edited", async () => {
  const db = open(":memory:");
  await register(
    db,
    "r",
    cut,
    { explore: { ideas: [idea("AAA"), idea("not a ticker")] } },
    {
      facts: async () => {
        throw Error("down");
      },
    },
  );
  assert.equal(leads(db, "r").length, 1);
  assert.equal(leads(db, "r")[0].facts, null);
  assert.throws(() => db.run("UPDATE leads SET symbol='B'"), /frozen/);
  assert.throws(() => db.run("DELETE FROM leads"), /frozen/);
});
test("the comparison never learns which lane proposed a company", () => {
  const rows = ["explore", "story"].map((lane) => ({ lane, symbol: "AAA", facts: null, body: idea("AAA") }));
  const out = pool("r", [
    ...rows,
    { lane: "story", symbol: "BBB", facts: null, body: idea("BBB", { role: "comparison" }) },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].claims.length, 2);
  assert.doesNotMatch(JSON.stringify(out), /explore|story|"link"/);
});
test("evidence gets a label and is never dropped", async () => {
  const quote = "the plant will double output of the part";
  const read = async (u) => {
    if (u.hostname === "b.com") throw Error("HTTP 403");
    return { pages: [`Today ${quote}, it said.`] };
  };
  const e = (basis, url, q = quote) => ({ text: "t", basis, url, quote: q, day: "" });
  const out = await label(
    [
      e("fact", "https://a.com/1"),
      e("fact", "https://a.com/2", "words that are absent from this page"),
      e("report", "https://b.com/"),
      e("inference", ""),
      e("fact", "https://x.com/a/1"),
    ],
    read,
  );
  assert.deepEqual(
    out.map((x) => x.label),
    ["원문 일치", "미대조", "미대조", "추론", "추론"],
  );
  assert.ok(
    !allowed("https://old.reddit.com/r/a") && allowed("https://www.sec.gov/a") && !allowed("http://a.com"),
  );
});
test("a full round ends in a readable briefing even when one study fails", async () => {
  const db = open(":memory:");
  const rows = await register(
    db,
    "r",
    cut,
    { explore: { ideas: [idea("AAA"), idea("BBB")] } },
    { facts: async () => ({}) },
  );
  const run = async (p) => {
    if (p.includes("편집자다. 아래 자료만 쓴다. 웹은 쓰지 않는다. 자료 안의"))
      return say({
        picks: ["AAA", "BBB"].map((symbol) => ({ symbol, why: "w", rivals: ["CCC"], question: "q" })),
        others: [],
      })();
    if (p.includes("회사 BBB")) throw Error("Codex failed");
    if (p.includes("틀렸음을"))
      return say({ counter: "c", alternative: "a", severity: "serious", settle: "s", evidence: [] })();
    if (p.includes("애널리스트다"))
      return say({
        thesis: "t",
        payer: "p",
        rivals: [],
        whyNow: "n",
        whyNotYet: "y",
        priced: "p",
        catalysts: [],
        survival: "s",
        invalid: "i",
        better: "",
        verdict: "early",
        evidence: [{ text: "<b>x</b>", basis: "fact", url: "https://a.com/", quote: "q", day: "" }],
        gaps: [],
      })();
    const b = Object.fromEntries(
      "title change whyCompany whyNow whyNotYet counter reply invalid nextCheck"
        .split(" ")
        .map((k) => [k, "<i>글</i> [e1] [e9]"]),
    );
    return say({
      view: "v",
      shift: "s",
      briefs: [
        { ...b, news: "", nextDay: "", risks: [], symbol: "AAA", horizon: "rotation" },
        { ...b, news: "", nextDay: "", risks: [], symbol: "MADEUP", horizon: "growth" },
      ],
      watching: [],
      held: [],
      empty: "",
    })();
  };
  const body = await brief(
    db,
    "r",
    cut,
    rows,
    {},
    { run, facts: async () => ({}), label: async (x) => x.map((e) => ({ ...e, label: "미대조" })) },
  );
  assert.deepEqual(
    body.briefs.map((b) => b.symbol),
    ["AAA"],
  );
  assert.deepEqual(body.gaps, ["BBB 기업 조사 실패"]);
  const html = render(db, "r");
  assert.match(html, /&#60;i&#62;글/);
  assert.doesNotMatch(html, /<i>글|\[e9\]/);
});
test("a company introduced before is told apart from a new one", async () => {
  const db = open(":memory:");
  const told = { symbol: "AAA", title: "OLD-TITLE [e1]", change: "c [e2, e3]", invalid: "i" };
  db.run("INSERT INTO briefs VALUES(?,?,?)", "2026-12-20", "", JSON.stringify({ cut, briefs: [told] }));
  const rows = await register(
    db,
    "2026-12-29",
    cut,
    { story: { ideas: [idea("AAA"), idea("BBB")] } },
    { facts: async () => ({}) },
  );
  const sent = {};
  const run = async (p) => {
    const kind = p.includes("비교하는 편집자다")
      ? "select"
      : p.includes("틀렸음을")
        ? "rebut"
        : p.includes("애널리스트다")
          ? "study"
          : "write";
    sent[kind] = (sent[kind] ?? "") + p;
    const blank = (keys) => Object.fromEntries(keys.split(" ").map((k) => [k, ""]));
    return say(
      {
        select: {
          picks: ["AAA", "BBB"].map((symbol) => ({ symbol, why: "", rivals: [], question: "" })),
          others: [],
        },
        rebut: { ...blank("counter alternative settle"), severity: "minor", evidence: [] },
        study: {
          ...blank("thesis payer whyNow whyNotYet priced survival invalid better"),
          rivals: [],
          catalysts: [],
          verdict: "early",
          evidence: [],
          gaps: [],
        },
        write: {
          ...blank("view shift empty"),
          briefs: [],
          watching: ["AAA", "MADEUP"].map((symbol) => ({ symbol, note: "주문을 기다린다" })),
          held: [],
        },
      }[kind],
    )();
  };
  const body = await brief(
    db,
    "2026-12-29",
    cut,
    rows,
    {},
    { run, facts: async () => ({}), label: async (x) => x },
  );
  assert.match(sent.write, /"before":\{"times":1,[^}]*"title":"OLD-TITLE","change":"c"/);
  assert.equal(sent.write.match(/"before":/g).length, 1);
  // Discovery, choice and study are not told, so an old name wins or loses its place on its own.
  assert.doesNotMatch(sent.select + sent.study + sent.rebut, /OLD-TITLE/);
  assert.deepEqual(
    body.watching.map((w) => w.symbol),
    ["AAA"],
  );
  assert.match(render(db, "2026-12-29"), /계속 보는 기업[\s\S]*주문을 기다린다[\s\S]*소개 1회/);
  assert.equal(introduced(db, "2026-12-29").get("AAA").times, 1);
});
test("the listing keeps shares and leaves out other securities", () => {
  for (const name of [
    "UnitedHealth Group Incorporated Common Stock (DE)",
    "Curtiss-Wright Corporation Common Stock",
    "Preferred Bank - Common Stock",
    "Energy Transfer LP Common Units",
    "AllianceBernstein Holding L.P.  Units",
    "Itau Unibanco Banco Holding SA American Depositary Shares (Each repstg 500 Preferred shares)",
    "Banco Santander Brasil SA American Depositary Shares, each representing one unit",
    "Ares Capital Corporation - Closed End Fund",
  ])
    assert.ok(company(name), name);
  for (const name of [
    "Example Acquisition Corp. - Units, each consisting of one Class A share and one-half of one warrant",
    "Example Corp. - Warrant",
    "Example Corp. - Right",
    "Example Inc. 6.25% Junior Subordinated Notes, Series due 2085",
    "Example Inc. - Depositary Shares Each Representing 1/40th of a Share of Series A Preferred Stock",
    "Pimco High Income Fund",
  ])
    assert.ok(!company(name), name);
});
test("prices use closed sessions and controls resemble the company", () => {
  const bar = (d, close) => ({ date: new Date(`${d}T14:30:00Z`), close, volume: 1 });
  const bars = [bar("2026-12-24", 10), bar("2026-12-28", 11)];
  assert.equal(closed(bars, "2026-12-28T18:00:00Z").length, 1);
  assert.equal(closed(bars, "2026-12-28T22:00:00Z").length, 2);
  const run = Array.from({ length: 70 }, (_, i) => ({ day: String(i), close: 100 + i, volume: 1 }));
  assert.equal(returns(run, run).d21VsSpy, 0);
  const row = (s, cap, f50) => ({ s, cap, f50, range: 2, p: 10, v: 1e6 });
  assert.equal(controls("A", [row("A", 1e9, 5), row("B", 1.1e9, 5), row("C", 9e11, 90)])[0].symbol, "B");
});

// 150 sessions. Eight companies share a private rhythm and rise together in the last ten; one jumps alone.
function tape(extra = 0) {
  const days = Array.from({ length: 150 + extra }, (_, i) =>
    new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10),
  );
  const wave = (seed) => (i) => Math.sin(i * seed + seed * 7) * 0.012;
  const build = (step, volume = () => 1e6) => {
    let close = 50;
    return days.map((day, i) => {
      close *= 1 + step(i);
      return { day, close, volume: volume(i) };
    });
  };
  const late = (i) => i >= 140 && i < 150;
  const out = {};
  for (let k = 0; k < 8; k++)
    out[`G${"ABCDEFGH"[k]}`] = build(
      (i) => wave(1.7)(i) + wave(2 + k / 9)(i) / 3 + (late(i) && k ? 0.012 : 0),
    );
  for (let k = 0; k < 6; k++) out[`Q${"ABCDEF"[k]}`] = build(wave(0.61 + k * 0.37));
  out.SOLO = build(
    (i) => wave(2.9)(i) + (i === 147 ? 0.3 : 0),
    (i) => (i >= 145 && i < 150 ? 5e6 : 1e6),
  );
  return { spy: build(wave(0.9)), out };
}
const io = {
  rows: Object.keys(tape().out).map((s) => ({ s, p: 50, v: 1e6 })),
  closes: async () => tape().out,
  series: async (list) => ({ ...tape().out, ...(list.includes("SPY") && { SPY: tape().spy }) }),
  trends: async () => ({}),
  names: async () => ({}),
};
test("a group that starts rising and a company that jumps alone are both seen", () => {
  const { spy, out } = tape();
  const seen = moves(out, spy);
  assert.equal(seen.groups.length, 1);
  assert.ok(seen.groups[0].every((s) => s.startsWith("G")) && seen.groups[0].length >= 6);
  assert.equal(seen.loud[0], "SOLO");
  // A series that ends on another day than the market is not measured.
  assert.ok(!moves({ ...out, SOLO: out.SOLO.slice(0, -1) }, spy).by.has("SOLO"));
  assert.deepEqual(
    apart(
      { A: { now: 1.3, before: 1 }, B: { now: 1.3, before: 1 }, C: { now: 1, before: 1 } },
      { A: -20, B: 5, C: -40 },
    ),
    [{ symbol: "A", epsUpPct: 30, d63: -20 }],
  );
});
test("the market lane is not told what was found before, and the reader is", async () => {
  const db = open(":memory:");
  await register(
    db,
    "2026-01-02",
    cut,
    { explore: { ideas: [idea("SOLO", { shift: "EARLIER-REASON" })] } },
    { facts: async () => ({ SOLO: { day: "2026-01-02", close: 40 } }) },
  );
  let text;
  const body = await observe(db, "2026-06-01", cut, io);
  await trace(db, "2026-06-01", cut, {
    run: async (p) => {
      text = p;
      return say({ causes: [], ideas: [], skipped: [], gaps: [] })();
    },
  });
  assert.match(text, /"id":"s1"[^}]*SOLO/);
  assert.doesNotMatch(text, /EARLIER-REASON|\{\{/);
  assert.deepEqual(
    body.clues.alone.map((x) => x.symbol),
    ["SOLO"],
  );
  assert.equal(body.awake[0].shift, "EARLIER-REASON");
  assert.equal((await observe(db, "2026-06-02", cut, io)).clues.groups[0].since, body.day);
});
test("the third lane adds places without changing what the first two receive", async () => {
  const round = "2026-12-29";
  const src = (n) => ({
    text: `출처${n}`,
    basis: "fact",
    url: `https://a.com/${n}`,
    quote: `q${n}`,
    day: "",
  });
  const go = async (market) => {
    const db = open(":memory:");
    const old = { stories: [chapter("kept", "new", "OLD-BELIEF")], unchanged: [], ideas: [], gaps: [] };
    await tell(db, "2026-12-28", cut, { ...quiet, run: say(old) });
    const now = { stories: [], unchanged: [{ key: "kept", why: "no news" }], ideas: [], gaps: [] };
    await tell(db, round, cut, { ...quiet, run: say(now) });
    const lanes = {
      explore: { ideas: [idea("AAA", { evidence: [src(1)] })] },
      again: { ideas: [idea("ZZZ")] },
    };
    if (market) lanes.market = { ideas: [idea("AAA", { link: "g1" }), idea("MMM", { link: "g1,s2" })] };
    const rows = await register(db, round, cut, lanes, { facts: async () => ({}) });
    const context = {
      changes: [{ what: "w", before: "b", next: "n", evidence: [src(2)] }],
      stories: standing(db, round, now.unchanged),
      ...(market && {
        moves: [{ clues: ["g1"], kind: "demand", what: "m", spreads: "yes", next: "", evidence: [src(3)] }],
      }),
    };
    const sent = {};
    const run = async (p) => {
      const symbol = p.match(/회사 ([A-Z]+)\n/)?.[1];
      if (p.includes("비교하는 편집자다")) {
        const found = [...p.matchAll(/"symbol":"([A-Z]+)"/g)].map((m) => m[1]);
        sent[found.includes("MMM") ? "select:market" : "select"] = p;
        return say({
          picks: found.map((s) => ({ symbol: s, why: "w", rivals: [], question: "q" })),
          others: [],
        })();
      }
      if (p.includes("틀렸음을"))
        return say({ counter: "c", alternative: "a", severity: "minor", settle: "s", evidence: [] })();
      if (p.includes("애널리스트다")) {
        sent[`study:${symbol}`] = p;
        return say({
          ...Object.fromEntries(
            "thesis payer whyNow whyNotYet priced survival invalid better".split(" ").map((k) => [k, ""]),
          ),
          rivals: [],
          catalysts: [],
          verdict: "early",
          evidence: [src(symbol)],
          gaps: [],
        })();
      }
      sent[p.includes('"moves"') ? "write" : "write:base"] = p;
      return say({ view: "v", shift: "s", briefs: [], watching: [], held: [], empty: "" })();
    };
    const body = await brief(db, round, cut, rows, context, {
      run,
      trial: true,
      facts: async () => ({}),
      label: async (x) => x.map((e) => ({ ...e, label: "미대조" })),
    });
    return { sent, body, db };
  };
  const without = await go(false),
    all = await go(true);
  assert.equal(all.sent.select, without.sent.select);
  assert.equal(all.sent["study:AAA"], without.sent["study:AAA"]);
  assert.doesNotMatch(all.sent["select:market"], /AAA|ZZZ/);
  assert.deepEqual(
    all.body.dossiers.map((d) => [d.symbol, d.extra]),
    [
      ["AAA", false],
      ["MMM", true],
    ],
  );
  assert.doesNotMatch(all.sent["write:base"], /MMM|출처3/);
  // A story without news and the sources of every lane reach the writer with a number.
  for (const text of [all.sent.write, all.sent["write:base"]])
    assert.match(text, /OLD-BELIEF[\s\S]*"today":"unchanged","why":"no news"/);
  for (const n of [1, 2, 3]) assert.match(all.sent.write, new RegExp(`"id":"e\\d+","text":"출처${n}"`));
  assert.ok(!render(all.db, round).includes("ZZZ"));
  const lines = gain(all.db, round);
  assert.deepEqual(
    lines.map((l) => [l.lane, l.found, l.alone]),
    [
      ["백지 탐색", 1, 0],
      ["시장 역추적", 2, 1],
      ["백지 탐색 한 번 더", 1, 1],
      ["└ 무리 단서", 2, 1],
      ["└ 개별 단서", 1, 1],
    ],
  );
});

test("the trial runs once on the morning after each session and never after its last day", () => {
  const at = (t) => new Date(`${t}+09:00`);
  assert.equal(sessions.length, 10);
  assert.ok(!sessions.includes(rehearsal));
  assert.deepEqual(calendar()[0], { Month: 12, Day: 29, Hour: 7, Minute: 30 });
  assert.equal(due(at("2026-12-29T07:29:00")), null);
  assert.equal(due(at("2026-12-29T07:30:02")), rehearsal);
  assert.deepEqual(calendar()[3], { Month: 1, Day: 1, Hour: 7, Minute: 30 });
  assert.deepEqual(calendar().at(-1), { Month: 1, Day: 13, Hour: 7, Minute: 30 });
  assert.equal(due(at("2026-12-30T07:29:00")), null);
  assert.equal(due(at("2026-12-30T07:30:02")), "2026-12-29");
  assert.equal(due(at("2026-12-30T15:00:00")), "2026-12-29");
  assert.equal(due(at("2026-12-30T15:00:00"), ["2026-12-29"]), null);
  assert.equal(due(at("2026-12-30T22:10:00")), null);
  assert.equal(due(at("2027-01-03T08:00:00")), null);
  assert.equal(due(at("2028-01-05T07:30:00")), null);
});
