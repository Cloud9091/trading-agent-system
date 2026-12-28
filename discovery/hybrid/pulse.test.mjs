import assert from "node:assert/strict";
import test from "node:test";
import { calendarAt, rankCalendar } from "./market/calendar.mjs";
import { priceAlerts } from "./market/live.mjs";
import { renderPulse } from "./market/pulse-brief.mjs";
import { activeSignals, assess, routeReviews, selectLeads, storeSignals } from "./market/signals.mjs";
import { companyDates, daily, latest, track } from "./market/track.mjs";
import { journal } from "./memory/journal.mjs";
import { hash } from "./store.mjs";

const cut = "2030-05-30T16:00:00Z",
  later = "2030-05-31T16:00:00Z";
const proof = { status: "match" },
  url = "https://example.org/announcement";
const event = {
  url,
  proof,
  key: "release",
  symbols: [],
  title: "Decision",
  day: "2030-06-02",
  time: "2030-06-02T13:00:00Z",
  watch: "sales",
  consensus: "3%",
};
const initial = calendarAt(
  null,
  [event, { ...event, key: "call", time: "2030-06-02T14:00:00Z" }],
  [],
  cut,
  cut,
);
test("omission preserves the event, postponement and cancellation require a source match and affect one stage", () => {
  const change = { ...event, day: "", time: "", window: "June", state: "postponed" };
  const held = calendarAt(initial, [{ ...change, proof: { status: "unavailable" } }], [], later, later);
  assert.equal(held.calendar[0].day, event.day);
  assert.match(held.calendar[0].notice, /확인/);
  const next = calendarAt(held, [change], [], later, later);
  const entry = next.calendar.find((x) => x.key === "release");
  assert.equal(entry.was, event.time);
  assert.equal(entry.checkDay, "2030-06-01");
  assert.equal(entry.status, "연기");
  const closed = calendarAt(next, [{ ...event, state: "canceled" }], [], later, later);
  assert.deepEqual(
    closed.calendar.map((x) => x.key),
    ["call"],
  );
  assert.equal(closed.reviews[0].canceled, true);
  assert.equal(calendarAt(closed, [event], [], later, later).calendar.length, 1);
});
test("early result and verified revision retain the original comparison and release time", () => {
  const measured = { date: "2030-05-31", time: later, actual: "4%", eventKey: event.key, symbols: [], url };
  const first = calendarAt(initial, [], [measured], later, later);
  const corrected = calendarAt(
    first,
    [],
    [
      {
        ...measured,
        proof,
        url: `${url}2`,
        replacesUrl: url,
        revision: "correction",
        actual: "5%",
        time: event.time,
      },
    ],
    event.time,
    event.time,
  );
  assert.equal(corrected.reviews[0].baseline, "3%");
  assert.equal(corrected.reviews[0].original, "4%");
  assert.equal(corrected.reviews[0].actual, "5%");
  assert.equal(corrected.reviews[0].time, later);
  assert.equal(corrected.calendar[0].key, "call");
});
test("shock changes the order without losing postponed or due checks", () => {
  const rows = [
    { ...event, rank: 1 },
    { ...event, key: "inflation", topic: "금리·물가", rank: 2 },
  ];
  const result = rankCalendar(rows, cut, [{ topic: "금리·물가" }]);
  assert.equal(result[0].previousRank, 2);
  assert.equal(result[0].reason, "관련 위험 신호");
  assert.equal(result.length, 2);
  const dates = companyDates([], [{ symbol: "XX", day: "2030-06-20", eps: 1 }], cut);
  const revised = companyDates(dates, [{ symbol: "XX", day: "2030-06-21", eps: 1 }], later);
  assert.equal(revised[0].was, "2030-06-20");
  assert.equal(revised[0].frozen, cut);
  assert.equal(companyDates(revised, [{ symbol: "XX", error: true }], later).length, 1);
});
const item = {
  title: "Data center power shortage triggers new capacity orders",
  url,
  time: cut,
  available: cut,
  source: "feed",
  symbols: [],
};
function seeded() {
  const db = journal(":memory:");
  for (const [symbol, product] of [
    ["ABC", "optical fiber"],
    ["DEF", "transceiver"],
    ["XYZ", "software"],
  ]) {
    db.run(
      "INSERT INTO paths VALUES(?,?,?,?,?,?)",
      symbol,
      symbol,
      "1",
      product,
      cut,
      JSON.stringify({ symbol, product, id: symbol }),
    );
    db.run("INSERT INTO revisions(path,job,recorded,snapshot) VALUES(?,?,?,?)", symbol, symbol, cut, "{}");
  }
  return db;
}
test("one shock independently triggers risk, new research and only the two exposed paths, even with exhausted budget", () => {
  const db = seeded();
  db.charge("full", "search", "t");
  db.settle("full", { receipt: { usage: { input: 180000, output: 20 } } });
  assert.throws(() => db.charge("followup", "search", "t"), /budget/);
  assert.equal(storeSignals(db, [item, item, { ...item, url: `${url}?utm_source=x` }], cut).length, 1);
  const signals = activeSignals(db);
  assert.equal(signals[0].risk, 2);
  assert.equal(selectLeads(signals).length, 1);
  assert.equal(routeReviews(db, signals), 2);
  assert.equal(routeReviews(db, signals), 0);
  assert.deepEqual(
    db.all("select path from jobs order by path").map((x) => x.path),
    ["ABC", "DEF"],
  );
  assert.equal(db.get("select count(*) n from revisions").n, 3);
  assert.equal(db.get("select count(*) n from calls").n, 1);
  db.close();
});
test("a verified withdrawal supersedes only the corresponding queue entries and retains the audit trail", () => {
  const db = seeded();
  storeSignals(db, [item, { ...item, url: `${url}2`, title: "Emergency bank shutdown" }], cut);
  routeReviews(db, activeSignals(db));
  const t = db.claim(db.get("select id from jobs limit 1").id);
  const withdrawal = {
    ...item,
    source: "daily",
    title: "Withdrawn",
    quote: "We retract the prior release",
    replacesUrl: url,
    revision: "withdrawal",
    url: `${url}/withdrawn`,
    available: later,
  };
  storeSignals(db, [{ ...withdrawal, proof, url: "https://other.org/report" }], later);
  assert.equal(activeSignals(db).filter((x) => x.risk === 2).length, 2);
  storeSignals(db, [{ ...withdrawal, proof }], later);
  assert.equal(activeSignals(db).filter((x) => x.risk === 2).length, 1);
  assert.equal(activeSignals(db).find((x) => x.closed).previous, item.title);
  assert.equal(db.get("select count(*) n from jobs where status='superseded'").n, 2);
  assert.throws(() => db.finish(t, "done"), /stale worker/);
  assert.equal(storeSignals(db, [item], later).length, 0);
  assert.equal(db.get("select count(*) n from signals").n, 4);
  db.close();
});
test("multiple headlines for one transaction are represented by the industry-specific story", () => {
  const rows = [
    "Firm nears deal to acquire New Media Group",
    "Firm nears deal to acquire software firm New Media Group",
    "Rocket launch opens satellite market",
  ].map((title, i) => assess({ ...item, title, url: url + i }));
  assert.deepEqual(
    selectLeads(rows).map((x) => x.topic),
    ["소프트웨어", "우주·항공"],
  );
  assert.equal(assess({ ...item, url: null }).incident, null);
});
test("a delayed price snapshot or rebound cannot undo a previous risk", () => {
  const db = journal(":memory:");
  const snapshot = {
    date: cut.slice(0, 10),
    indices: [{ key: "idx", group: "index", name: "index", change: -3 }],
    sectors: [],
  };
  assert.equal(priceAlerts({ ...snapshot, stale: true }, cut).length, 0);
  assert.equal(priceAlerts(snapshot, later).length, 0);
  storeSignals(db, priceAlerts(snapshot, cut), cut);
  snapshot.indices[0].change = 2.7;
  storeSignals(db, priceAlerts(snapshot, cut), cut);
  assert.equal(activeSignals(db).filter((x) => x.value < 0).length, 1);
  db.close();
});
test("a first run with no symbols or calendar delivers before a slow price call, then preserves gaps and deduplicates", async () => {
  const db = journal(":memory:");
  const row = {
    id: "id",
    url,
    title: "Rocket launch after emergency shutdown <script>",
    available_at: cut,
    article_time: cut,
  };
  let unblock;
  const market = new Promise((resolve) => {
    unblock = resolve;
  });
  const api = {
    news: async () => ({ data: [row, { ...row, id: "other", available_at: later }] }),
    marketView: () => market,
  };
  let delivered = false;
  const first = await track(db, api, cut, (r) => {
    if (r.length) {
      delivered = true;
      unblock(null);
    }
  });
  assert.ok(delivered);
  assert.equal(first.feedCount, 1);
  assert.equal(first.leads.length, 1);
  assert.equal(first.jobs, 0);
  assert.doesNotMatch(renderPulse(first), /<script>/);
  const second = await track(db, null, later);
  assert.ok(second.gaps.some((x) => x.includes("기사 수집 실패")));
  assert.equal(second.lastGood, cut);
  assert.equal(second.changes.length, 0);
  assert.equal(latest(db).risks.length, 1);
  db.close();
});

test("a saved daily observation retains its identity across pulse and daily replay", () => {
  const db = journal(":memory:");
  const body = { cut, calendar: [], news: [] },
    id = hash(body);
  db.run(
    "INSERT INTO market_views VALUES(?,?,?,?,?,?)",
    id,
    cut.slice(0, 10),
    cut,
    cut,
    null,
    JSON.stringify(body),
  );
  assert.deepEqual(daily(db), { ...body, id });
  db.close();
});
