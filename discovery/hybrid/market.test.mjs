import assert from "node:assert/strict";
import test from "node:test";
import { render } from "./market/brief.mjs";
import { et, move, summarize } from "./market/prices.mjs";
import { request } from "./market/scan.mjs";
import { actions, calendarAt, collect, filterNews } from "./market/view.mjs";
import { journal } from "./memory/journal.mjs";

const cut = "2030-05-30T16:00:00Z";
const later = "2030-06-04T20:30:00Z";
const common = { url: "https://www.example.com/press", symbols: ["XYZ"], quote: "some words here", time: "" };
const item = {
  ...common,
  key: "k",
  title: "release",
  watch: "demand",
  consensus: "3%",
  day: "2030-06-04",
  time: "2030-06-04T14:00:00Z",
};
const article = {
  ...common,
  date: item.day,
  time: item.time,
  headline: "Report",
  fact: "Change",
  impact: "Review",
  route: "discovery",
  eventKey: "k",
  actual: "4%",
};
const initial = calendarAt(null, [item], [], cut, cut);
test("a clean market starts with only the prompt and time, without P1 or P2 data", () => {
  const s = request(cut, null);
  assert.ok(s.includes(cut));
  assert.doesNotMatch(s, /직전 관찰 자료|AAOI|CRM|NVDA|FOMC/);
  assert.match(request(cut, { ...initial, cut, thesis: "known" }), /known/);
  const db = journal(":memory:");
  assert.equal(db.get("SELECT COUNT(*) n FROM paths").n, 0);
  assert.equal(db.get("SELECT COUNT(*) n FROM market_views").n, 0);
  db.charge("old", "search", "old", cut);
  db.settle("old", { receipt: { usage: { input_tokens: 1000, output_tokens: 20 } } });
  db.charge("market", "market", "new", cut);
  db.settle("market", { receipt: { usage: { input_tokens: 5000, output_tokens: 20 } } });
  assert.throws(() => db.charge("again", "market", "new", cut), /budget/);
  db.charge("follow", "search", "old", cut);
  db.close();
});
test("results compare only with a previously saved expectation and do not rewrite it", () => {
  const r = calendarAt(initial, [{ ...item, consensus: "5%" }], [article], later, later);
  assert.equal(r.reviews[0].baseline, "3%");
  assert.equal(r.reviews[0].actual, "4%");
  assert.equal(r.calendar.length, 0);
  assert.equal(initial.calendar[0].consensus, "3%");
  const early = calendarAt(initial, [], [{ ...article, date: "2030-05-30", time: cut }], later, later);
  assert.equal(early.reviews[0].baseline, "");
  const delayed = calendarAt(initial, [], [], later, later);
  assert.equal(delayed.calendar[0].status, "발표 확인 대기");
  assert.equal(delayed.reviews.length, 0);
});
test("unknown times, duplicate headlines and post-cutoff news", () => {
  const other = { ...article, time: "", date: "2030-05-30" };
  assert.deepEqual(filterNews([other, { ...other, url: `${other.url}#test` }, article], cut), [other]);
  const n = calendarAt(null, [{ ...item, time: "", day: "" }], [], cut, cut);
  assert.equal(n.calendar[0].status, "일정 미정");
  const tasks = actions({ news: [{ ...other, proof: { status: "unavailable" } }] });
  assert.equal(tasks[0].payload.incident.day, other.date);
  assert.equal(tasks[0].payload.proof, "unavailable");
});
test("after-hours events use the following session. No partial benchmark is invented", () => {
  const bars = [1, 4, 5, 6].map((d, i) => ({ date: `2030-06-0${d}`, close: 100 + i, status: "settled" }));
  const market = { series: { XYZ: { bars, basis: "a" }, ABC: { bars, basis: "a" } } };
  const event = { date: "2030-06-04", time: "2030-06-04T21:00:00Z" };
  assert.equal(et(event.time).slice(11), "17:00");
  assert.equal(move(market, "XYZ", "ABC", event).to, "2030-06-05");
  assert.equal(move(market, "XYZ", "ABC", event, 1).to, "2030-06-06");
  assert.equal(move(market, "XYZ", "ABSENT", event).relative, null);
  assert.equal(move(market, "XYZ", "ABC", event).relative, 0);
  assert.equal(move(market, "XYZ", "ABC", event, 2), null);
});
test("market summary excludes other sessions and prices published later", () => {
  const date = cut.slice(0, 10);
  const sector = {
    session_date: date,
    change: { percent: 2, to_period: { end: date } },
    group: "sector",
    instrument: { key: "security:XYZ" },
  };
  const summary = summarize(
    {
      data: {
        data: [sector, { ...sector, session_date: "2027-02-01" }, { ...sector, price_time: later }],
        breadth: { session_date: date },
        freshness: {},
      },
    },
    cut,
  );
  assert.equal(summary.sectors.length, 1);
});
test("a first report works without prices and escapes untrusted text", async () => {
  const view = await collect(
    {
      cut,
      prompt: "test",
      receipt: { searches: 1 },
      answer: {
        benchmark: "",
        news: [],
        calendar: [item],
        opportunity: {},
        thesis: "<script>no</script>",
        gaps: [],
      },
    },
    null,
    false,
  );
  const html = render({ ...view, id: "test" });
  assert.match(html, /첫 관찰/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /자료가 부족/);
});
