import assert from "node:assert/strict";
import test from "node:test";
import { open } from "../../radar/store.mjs";
import { audit } from "../../radar/toss.mjs";
import { priorSessionQuote, session } from "./calendar.mjs";

const cut = "2026-12-26T13:00:00Z";
const day = "2026-12-26";
const closed = {
  today: { date: day, regularMarket: null, integrated: null },
  previousBusinessDay: { date: "2026-12-24" },
  nextBusinessDay: { date: "2026-12-28" },
};
test("holiday only accepts the immediately preceding session, never a missing quote", () => {
  const quote = { indices: [{}], date: "2026-12-24" };
  const us = session("US", day, closed);
  assert.equal(priorSessionQuote(us, quote, cut), true);
  assert.equal(priorSessionQuote(us, null, cut), false);
  assert.equal(priorSessionQuote(us, { ...quote, stale: true }, cut), false);
  assert.equal(priorSessionQuote(us, { ...quote, date: "2026-12-23" }, cut), false);
  assert.equal(priorSessionQuote(us, quote, "2026-12-28T15:00:00Z"), false);
  assert.throws(() => session("US", day, { ...closed, today: { date: day } }));
  assert.throws(() => session("US", "2026-12-25", closed));
});
test("US early close crosses Korean midnight and prior date expires at regular open", () => {
  const date = "2026-12-24";
  const us = session("US", date, {
    ...closed,
    previousBusinessDay: { date: "2026-12-23" },
    today: {
      date,
      regularMarket: { startTime: `${date}T23:30:00+09:00`, endTime: "2026-12-25T03:00:00+09:00" },
    },
  });
  assert.equal(us.close, Date.parse(`${date}T18:00:00Z`));
  const quote = { indices: [{}], date: us.previous };
  assert.equal(priorSessionQuote(us, quote, `${date}T14:29:59Z`), true);
  assert.equal(priorSessionQuote(us, quote, `${date}T14:30:00Z`), false);
});
test("compare same-day USD only, flag stale and failed sources, never rewrite prices", async () => {
  const db = open(":memory:");
  try {
    const list = ["OK", "DRIFT", "MISSING", "STALE", "FAILED", "INACTIVE"];
    for (const s of list) db.prepare("INSERT INTO prices VALUES(?,?,?)").run(s, "2026-12-24", 100);
    const read = async (type, s) => {
      if (type === "calendar") return closed;
      if (type === "stocks")
        return list
          .filter((x) => x !== "MISSING")
          .map((symbol) => ({
            symbol,
            status: symbol === "INACTIVE" ? "INACTIVE" : "ACTIVE",
            currency: "USD",
          }));
      return [
        {
          timestamp: s === "STALE" ? "2026-12-23" : "2026-12-24",
          closePrice: s === "DRIFT" ? 101 : 100,
          currency: "USD",
        },
      ];
    };
    const r = await audit(db, ["FAILED"], read, cut, list, async () => {});
    assert.equal(r.checked, 2);
    assert.deepEqual(
      r.issues.map((x) => x.symbol),
      list.slice(1),
    );
    assert.equal(db.prepare("SELECT sum(close) AS total FROM prices").get().total, 600);
  } finally {
    db.close();
  }
});

test("calendar failure skips comparisons and preserves the existing quote warning", async () => {
  const db = open(":memory:");
  try {
    const read = async () => {
      throw Object.assign(new Error("private"), { status: 403 });
    };
    const result = await audit(db, [], read, cut);
    assert.equal(result.checked, 0);
    assert.equal(result.error, "HTTP 403");
    assert.ok(!JSON.stringify(result).includes("private"));
    assert.equal(priorSessionQuote(result.calendar.US, { date: "2026-12-24", indices: [{}] }, cut), false);
  } finally {
    db.close();
  }
});
