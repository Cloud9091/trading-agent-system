import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { ask } from "./ask.mjs";
import { brief, label, pool } from "./brief.mjs";
import { open } from "./db.mjs";
import { allowed, exploreText, leads, map, register, tell } from "./lanes.mjs";
import { closed, controls, returns } from "./market.mjs";
import { render } from "./page.mjs";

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
        { ...b, nextDay: "", risks: [], symbol: "AAA", horizon: "rotation" },
        { ...b, nextDay: "", risks: [], symbol: "MADEUP", horizon: "growth" },
      ],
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
