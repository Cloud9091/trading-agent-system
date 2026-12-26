import { strict as assert } from "node:assert";
import { test } from "node:test";
import { checks } from "../v11/examples.ts";
import { empty } from "../v11/logic.ts";
import type { Observation } from "../v11/types.ts";
import {
  active,
  digest,
  extra,
  type Fact,
  judge,
  knowledge,
  numbers,
  searchClues,
  subject,
} from "./evidence.ts";
import { combine, follow } from "./monitor.ts";
import { candidate, checkPorts, monitor, type Review, reviewPort } from "./ports.ts";
import { proposal, propose, route, second } from "./research.ts";
import { challenge } from "./review.ts";
import { settings } from "./settings.ts";

const x = checks[0] as Observation;
const at = "2026-04-20T00:00:00Z",
  next = "2026-04-21T00:00:00Z";
const r = route.parse({
  topic: "신규 수요",
  mechanism: "조건부 외주 발주",
  lens: "demand",
  question: "발주 증가 여부",
  rotation: "발주",
  growth: "마진",
  invalid: "발주 철회",
  terms: ["optical fiber"],
  query: "fiber cable orders",
  counterQuery: "fiber cable delays",
  firms: [],
});
const base = digest({
  issuer: null,
  subject: "case:x",
  relation: "thesis",
  origin: "buyer",
  url: "https://example.com/x",
  available: at,
  observed: at,
  expiry: "2027-12-31T00:00:00Z",
  detail: "구매 약정",
  direct: true,
  polarity: "supports",
  replaces: null,
  window: "rotation",
});
const item = (changes: Partial<Fact>) => ({ ...base, ...changes });
test("G0 graph has one research owner and no trading tool", () => {
  assert.ok(checkPorts().includes("discovery-g12"));
  assert.equal(candidate("x", "ABC", "supplier", at, empty, ["event"]).eligible, false);
});
test("no duplicate lens, invalid symbol or arbitrary network path", () => {
  assert.equal(proposal.safeParse({ routes: [r, { ...r, topic: "다른 이름" }] }).success, false);
  assert.ok(!route.safeParse({ ...r, query: "https://invalid.invalid/" }).success);
  assert.ok(!route.safeParse({ ...r, firms: [{ symbol: "../x", role: "supplier" }] }).success);
  assert.ok(second.safeParse({ reason: "근거 없음", route: null }).success);
  assert.throws(() => settings(["--events=9999"]));
});
test("critic has only proposition and aggregates, private input denied", () => {
  const p = challenge(x, r, { filings: 0, profitUp: 0, profitDown: 0, news: 0, mentions: 0, commercial: 0 });
  for (const v of [x.day, x.url, r.mechanism, r.invalid, String(x.issuer)]) assert.ok(!p.text.includes(v));
  assert.throws(() => propose({ ...x, rights: "private" }));
});
test("news query excludes later availability, unrelated hits and syndicated copies", () => {
  const a = {
    url: "https://example.com/art",
    title: "Optical fiber demand",
    instruments: ["security:ABC"],
    time: at,
    available: at,
    story: "story",
  };
  const news = searchClues(
    [
      a,
      a,
      { ...a, story: "copy" },
      { ...a, story: "other", title: "orders rise sharply" },
      { ...a, story: "late", title: "optical fiber capacity", available: next },
    ],
    r,
    at,
  );
  assert.equal(news.length, 1);
  assert.equal(extra(news, r), "ABC");
});
test("quarterly cutoff, units, issuer and reported change", () => {
  const q = (start: string, end: string, profit: number) => ({
    end,
    lines: ["Revenue", "Net Income (Loss)"].map((line, i) => ({
      line,
      value: i ? profit : 100,
      unit: "USD",
      start,
      sources: [
        { accepted_at: `${end}T17:00:00Z`, accession: "0000123456-26-123456", cik: "123", form: "10-Q" },
      ],
    })),
  });
  const a = q("2026-01-01", "2026-03-31", 4),
    b = q("2025-10-01", "2025-12-31", -2);
  assert.ok(numbers([a, b], at, "123")?.turnedPositive);
  assert.equal(numbers([a, b], at, "321"), null);
  assert.equal(numbers([a, b], "2026-02-01"), null);
  assert.equal(numbers([{ ...a, lines: a.lines.map((l) => ({ ...l, unit: "EUR" })) }, b], at), null);
});
test("late capture cannot become a live fact at publication", () => {
  const a = item({ observed: next });
  assert.equal(active([a], at, true).length, 0);
  assert.equal(active([a], at, false).length, 1);
  assert.equal(active([a], next, true).length, 1);
});
test("shared knowledge does not promote a firm or a different thesis", () => {
  const a = item({ subject: subject("Optical Fiber"), relation: "orders" });
  assert.equal(knowledge([a], { ...r, topic: "다른 제품 경로" }, at).length, 1);
  assert.equal(judge([a], "x", "rotation", at).state, "inferred");
  assert.equal(knowledge([a], { ...r, terms: ["lasers"] }, at).length, 0);
});
test("repeated report is a single source; conflicting independent evidence triggers review", () => {
  const weak = item({ direct: false }),
    other = item({ direct: false, id: "other", origin: "producer" });
  assert.equal(judge([weak, weak], "x", "rotation", at).state, "inferred");
  assert.equal(judge([weak, other], "x", "rotation", at).state, "supported");
  const conflict = judge([weak, other, item({ polarity: "challenges", id: "third" })], "x", "rotation", at);
  assert.ok(conflict.riskReview);
  assert.equal(conflict.state, "conflict");
});
test("retraction and horizon isolation are point-in-time", () => {
  const correction = item({
    id: "corr",
    polarity: "retract",
    replaces: base.id,
    available: next,
    observed: next,
  });
  assert.equal(judge([base, correction], "x", "rotation", at).state, "supported");
  assert.equal(judge([base, correction], "x", "rotation", next).state, "stale");
  assert.equal(judge([base], "x", "growth", at).state, "inferred");
  assert.equal(judge([base], "x", "rotation", "2028-01-01").state, "stale");
});
test("no duplicate check before due date, new risk reopens only its path", () => {
  const c = { key: "x", source: "s", opened: at, r };
  const initial = follow(c, [base], at, "live");
  assert.equal(initial.signature, follow(c, [base], next, "live").signature);
  assert.notEqual(initial.signature, follow(c, [base], "2026-08-01T01:00:00Z", "live").signature);
  const danger = item({ id: "risk", relation: "risk", polarity: "challenges" });
  const t = monitor("x", r, "s", [danger], at, true, at);
  assert.deepEqual(
    t.map((x) => x.action),
    ["review", "observe"],
  );
  assert.equal(monitor("y", r, "s", [danger], at, true, at)[0]?.riskReview, false);
  assert.throws(() => combine([base, item({ detail: "changed" })]));
});
test("bound review rejects stale snapshot, timeout and budget overflow", async () => {
  const a: Review = {
    answer: {
      verdict: "hold",
      weakest: "gap",
      counter: "counter",
      distinguish: "compare",
      rotation: "short",
      growth: "long",
    },
    key: "run",
    input: 45,
    output: 20,
  };
  const asOf = Date.parse(at),
    port = reviewPort(a, "snapshot", asOf);
  const req = { question: r.topic, evidence: ["src"], maxTokens: 100 };
  const ctx = {
    trace: "id",
    asOf,
    snapshot: "snapshot",
    deadlineMs: Date.now() + 9000,
    signal: AbortSignal.timeout(1000),
  };
  assert.ok((await port(req, ctx)).ok);
  assert.ok(!(await port({ ...req, maxTokens: 1 }, ctx)).ok);
  assert.ok(!(await port(req, { ...ctx, snapshot: "wrong" })).ok);
  assert.ok(!(await port(req, { ...ctx, deadlineMs: 0 })).ok);
});
