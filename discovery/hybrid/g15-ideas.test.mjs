import test from "node:test";
import assert from "node:assert/strict";
import { classifyIdeas, fromScan, fromResearch, representative, withReview } from "./market/ideas.mjs";
import { actions } from "./market/view.mjs";
import { researchRequest } from "./search.mjs";
import { research } from "./research.mjs";
import { packet as criticPacket, reviewArgs } from "./review.mjs";
import { journal } from "./memory/journal.mjs";
import { saveDecision, markDelivery } from "./memory/ideas.mjs";
import { seed, paths } from "./memory/watch.mjs";
import { ideaSummary } from "./report.mjs";
import { prompt, findings, attributed, review, companyReview } from "./contracts.ts";

const url = "https://public.example/company";
const cut = "2026-12-21T19:00:00.000Z",
  later = "2026-12-22T19:00:00.000Z";
const event = { url, id: "co", event: "sample event", day: cut.slice(0, 10) };
const item = (symbol, attrs = {}) => ({
  symbol,
  sourceUrl: url,
  eventId: "E",
  product: "power",
  before: "A",
  surprise: "new",
  role: "candidate",
  capture: "better " + symbol,
  remaining: "future",
  trigger: "renewal",
  due: "2027-01-05",
  invalid: "decline " + symbol,
  reason: "why " + symbol,
  rival: "",
  scope: "product",
  refs: [url],
  horizon: "rotation",
  ...attrs,
});
const quote = {
  url,
  quote: "new shared announcement of changes to the plan",
  locator: "section",
  observation: "change",
  proof: { status: "match" },
  round: 1,
};
const news = [
  {
    ...quote,
    date: event.day,
    symbols: ["AA", "BB"],
    route: "discovery",
    eventKey: "E",
    headline: "headline",
    fact: "observation",
    impact: "unconfirmed",
  },
];
const make = (...rows) => fromScan({ ideas: rows }, news, cut);
test("legacy input does not silently acquire a G1.5 role", () => {
  assert.equal(researchRequest(event, cut, null, false).request, prompt(event, cut, null));
  assert.equal(researchRequest(event, cut, null, false).shape, findings);
  assert.equal(researchRequest(event, cut, null, true).shape, attributed);
  assert.equal(
    fromScan({ companies: [{ ...item("AA"), role: undefined }] }, news, cut).ideas[0].role,
    "lead",
  );
});
test("a comparison-only issuer remains visible but never a new research symbol", () => {
  const p = make(item("AA"), item("BB", { role: "comparisonOnly" }));
  assert.deepEqual(
    p.candidates.map((x) => x.symbol),
    ["AA"],
  );
  assert.equal(p.primary.verification.status, "eventOnly");
  const job = actions({ news, selection: p })[0].payload;
  assert.deepEqual(job.symbols, ["AA"]);
  assert.equal(job.followup.idea, p.primary.id);
  assert.match(job.incident.event, /renewal/);
  assert.match(ideaSummary(p), /비교 전용/);
});
test("independent demand, products, horizons and as-of sources survive separately", () => {
  const p = make(item("AA"), item("AA", { product: "relay" }), item("AA", { horizon: "growth" }), item("BB"));
  assert.equal(new Set(p.ideas.map((x) => x.id)).size, 4);
  assert.equal(p.candidates.length, 3);
  assert.equal(p.growth.length, 1);
  assert.equal(representative(p).growth, "better AA");
  const q = make(item("AA", { role: "rejected" }), item("AA", { horizon: "growth" }));
  assert.equal(q.growth.length, 1);
  assert.equal(q.primary, null);
  assert.equal(
    classifyIdeas([item("AA")], [{ ...quote, knownAt: later }], cut).primary.verification.status,
    "unverified",
  );
});
test("same spend conflict requires an explicit competing purchase, period and reason", () => {
  const c = {
    eventId: "E",
    left: "AA",
    right: "BB",
    horizon: "rotation",
    product: "power",
    relation: "exclusive",
    buyer: "buyer",
    project: "project",
    spend: "tender",
    window: "June",
    difference: "license",
    refs: [url],
    preference: "right",
  };
  const rows = [item("AA"), item("BB")];
  for (const relation of ["shared", "independent", "unknown"])
    assert.equal(classifyIdeas(rows, news, cut, [{ ...c, relation }]).candidates.length, 2);
  assert.equal(classifyIdeas(rows, news, cut, [c]).primary.symbol, "BB");
  assert.equal(classifyIdeas(rows, news, cut, [{ ...c, window: "" }]).candidates.length, 2);
});
test("abstention and source withdrawal do not manufacture a representative", () => {
  for (const a of [
    make(item("BB", { role: "comparisonOnly" })),
    make(item("AA", { capture: "" })),
    make(item("", { role: "lead" })),
    fromScan({ ideas: [item("AA")] }, [], cut),
    fromScan({ ideas: [item("AA")] }, [{ ...news[0], revision: "withdrawal" }], cut),
  ]) {
    assert.equal(representative(a), null);
    assert.equal(a.ideas.length, 1);
  }
});
test("one rebuttal and quote can never certify unrelated companies", () => {
  const a = fromResearch(event, [{ answer: { ideas: [item("AA"), item("BB")] } }], [quote], cut);
  const check = {
    id: a.primary.id,
    counter: "against AA",
    next: "check AA",
    evidence: [{ url, quote: quote.quote, scope: "product" }],
  };
  const b = withReview(a, [quote], { checks: [check] }, cut);
  assert.equal(b.ideas[0].verification.status, "attributed");
  assert.equal(b.ideas[1].verification.status, "eventOnly");
  assert.equal(b.ideas[1].review, null);
  assert.equal(
    withReview(
      a,
      [quote],
      { checks: [{ ...check, evidence: [{ url, quote: "other", scope: "transaction" }] }] },
      cut,
    ).primary.verification.status,
    "eventOnly",
  );
});
test("real two-round research, one critique and private seed preserve issuer scope and unqueried ideas", async () => {
  let n = 0,
    critics = 0;
  const lookups = [];
  const answer = (ideas) => ({
    ideas,
    claims: [],
    firms: [],
    question: "review?",
    mechanism: "shared",
    invalid: "common",
    rotation: "all",
    growth: "all",
  });
  const out = await research(event, event.day, false, {
    search: async () => ({
      answer: answer(
        ++n === 1
          ? [
              item("AA"),
              item("BB", { role: "comparisonOnly" }),
              item("AA", { product: "relay" }),
              item("CC"),
              item("DD"),
            ]
          : [item("EE")],
      ),
      receipt: { at: cut, usage: { output_tokens: 7 } },
    }),
    checkCompany: async (f) => {
      lookups.push(f.symbol);
      return { ...f, values: null, status: "unavailable" };
    },
    critique: async (data) => {
      critics++;
      assert.equal(criticPacket(data).companies.length, 5);
      return {
        answer: {
          checks: [{ id: data.selection.primary.id, counter: "only AA", next: "later", evidence: [] }],
          counter: "all",
        },
      };
    },
  });
  assert.deepEqual(lookups, ["AA", "CC", "EE"]);
  assert.equal(critics, 1);
  assert.equal(out.firms.find((x) => x.symbol === "DD").status, "lookup-deferred");
  const db = journal(":memory:", 7);
  const run = { created: cut, cases: [out] };
  assert.equal(seed(db, run, "k"), 5);
  assert.equal(seed(db, run, "k"), 0);
  const records = paths(db);
  assert.ok(!records.some((x) => x.symbol === "BB"));
  const late = records.find((x) => x.symbol === "EE");
  assert.equal(late.thesis, "better EE");
  assert.equal(late.invalid, "decline EE");
  assert.equal(late.counter, "기업 반론 미검토");
  assert.equal(records.find((x) => x.product === "relay").counter, "기업 반론 미검토");
  db.close();
});
test("audit ledger retains abstentions, suppresses duplicate exposure, distinguishes strategy and maturity", () => {
  const db = journal(":memory:", 7),
    p = make(item("AA"), item("AA", { product: "relay" }), item("BB", { role: "comparisonOnly" }));
  const details = { cut, recorded: later, input: "snapshot", source: "view" };
  const id = saveDecision(db, p, details);
  assert.equal(saveDecision(db, p, details), id);
  assert.equal(db.get("select count(*) n from idea_choices").n, 3);
  assert.equal(db.get("select count(*) n from idea_refs").n, 3);
  assert.equal(db.get("select count(*) n from idea_outcomes").n, 10);
  assert.throws(() => markDelivery(db, id, "local", later, ""));
  assert.throws(() => markDelivery(db, id, "local", cut, "output"));
  for (let i = 0; i < 2; i++) markDelivery(db, id, "local", later, "output");
  assert.equal(db.get("select count(*) n from idea_outcomes").n, 20);
  assert.notEqual(saveDecision(db, make(), { ...details, strategy: "alternate" }), id);
  assert.equal(db.get("select count(*) n from idea_runs").n, 2);
  assert.deepEqual(db.all("pragma foreign_key_check"), []);
  db.close();
});
test("comparison identifiers are scoped to an event and horizon", () => {
  const x = make(
    item("AA", { rival: "BB" }),
    item("BB", { role: "comparisonOnly" }),
    item("BB", { horizon: "growth" }),
  );
  assert.deepEqual(
    x.comparisons[0].alternatives.map((r) => r.role),
    ["comparisonOnly"],
  );
  assert.equal(x.comparisons[2].alternatives.length, 0);
});
test("later corrective research can withdraw a first-round candidate without deleting the original round", async () => {
  const out = await research(event, event.day, false, {
    search: async (a, b, c, prior) => ({
      answer: {
        question: "?",
        ideas: [item("AA", { role: prior ? "rejected" : "candidate" })],
        firms: [],
        claims: [],
      },
      receipt: { at: cut, usage: { input_tokens: 2 } },
    }),
    checkCompany: async (f) => f,
  });
  assert.equal(out.rounds[0].answer.ideas[0].role, "candidate");
  assert.equal(out.firms.length, 0);
  assert.equal(out.selection.ideas[0].role, "rejected");
});
test("unassigned legacy company evidence is never treated as product confirmation", () => {
  const p = fromResearch(event, [{ answer: { ideas: [item("AA")] } }], [{ ...quote, round: 2 }], cut);
  assert.equal(p.primary.verification.status, "unverified");
});

test("headline-only market decisions stay unverified and escape user-visible strings", async () => {
  const { evaluatePublic } = await import("./shadow.mjs");
  const row = { ...news[0], time: "", actual: "", revision: "new", replacesUrl: "", symbols: ["AA"] };
  for (const k of ["proof", "round", "locator", "observation"]) delete row[k];
  const { eventId, ...candidate } = item("AA", { capture: "<script>example</script>" });
  const payload = {
    input: "a".repeat(64),
    cut,
    receipt: { at: later },
    answer: {
      thesis: "",
      expectation: "",
      concern: "",
      alternative: "",
      benchmark: "SPY",
      news: [row],
      calendar: [],
      gaps: [],
      opportunity: { lead: "", chain: "", rotation: "", growth: "", invalid: "", sourceUrl: "" },
      ideas: [candidate],
      comparisons: [],
    },
  };
  const result = evaluatePublic(payload);
  assert.equal(result.primary.verification.status, "unverified");
  assert.doesNotMatch(ideaSummary(result), /<script>/);
  assert.throws(() => evaluatePublic({ ...payload, receipt: { at: "2001-01-01" } }));
});
test("issuer catalysts survive without a product name, but generic events and unnamed orders do not", () => {
  for (const scope of ["company", "event"]) {
    const x = make(
      item("ZZZ", { scope, product: "", trigger: "follow next release", invalid: "deal reopens" }),
    );
    assert.equal(x.primary.basis, "issuer");
    assert.equal(x.primary.product, "");
    assert.match(representative(x).lead, /기업 전체/);
    assert.equal(make(item("ZZZ", { scope, product: "", invalid: "" })).primary, null);
  }
  for (const scope of ["product", "transaction", "industry"])
    assert.equal(make(item("ZZZ", { scope, product: "" })).primary, null);
});
test("issuer-level and product-level catalysts retain independent ledger identities", () => {
  const p = make(item("CCC", { scope: "company", product: "" }), item("CCC"));
  const db = journal(":memory:", 7);
  saveDecision(db, p, { source: "research", cut, recorded: later, input: "issuer-case" });
  assert.equal(db.get("select count(*) n from idea_choices where role='candidate'").n, 2);
  assert.equal(db.get("select count(*) n from idea_outcomes").n, 10);
  db.close();
});
test("critique asks for every hypothesis exactly once and leaves the general path unchanged", () => {
  const data = {
    event,
    cut,
    rounds: [{ answer: { question: "review?" } }],
    claims: [quote, { ...quote, quote: "unmatched", proof: { status: "domain" } }],
    firms: [{ symbol: "AA", values: null }],
  };
  const selection = make(
    item("AA"),
    item("AA", { product: "relay" }),
    item("AA", { horizon: "growth" }),
    item("BB", { role: "comparisonOnly" }),
  );
  const [general, generalText, generalShape] = reviewArgs(data);
  const [instruction, text, shape] = reviewArgs({ ...data, selection });
  assert.equal(generalShape, review);
  assert.doesNotMatch(general, /checks|hypotheses|판단 유보/);
  assert.deepEqual(JSON.parse(generalText), criticPacket(data));

  assert.equal(shape, companyReview);
  assert.ok(instruction.startsWith(general));
  const input = JSON.parse(text);
  assert.deepEqual(input.questions, ["review?"]);
  assert.deepEqual(
    input.excerpts.map((x) => [x.key, x.quote]),
    [["e1", quote.quote]],
  );
  assert.doesNotMatch(text, /unmatched/);
  assert.deepEqual(
    input.hypotheses.map((x) => [x.id, x.symbol, x.product, x.horizon, x.role]),
    selection.ideas.map((x, i) => [`h${i + 1}`, x.symbol, x.product, x.horizon, x.role]),
  );
  assert.equal(input.hypotheses.filter((x) => x.symbol === "AA").length, 3);
  for (const rule of [
    /모든 id를 빠짐없이 정확히 한 번씩/,
    /같은 기업이라도 제품이나 기간이 다르면 별도 가설/,
    /구체적 이유.*관측 하나/,
    /hold에 유보 이유/,
    /귀속할 수 없으면 evidence는 빈 배열/,
  ])
    assert.match(instruction, rule);
  assert.doesNotMatch(instruction, /실제 검토한 가설만/);

  const checks = input.hypotheses.map(({ id }) => ({
    id,
    counter: "",
    next: "다음 분기 공시",
    evidence: [],
    hold: "제품별 매출 자료 없음",
  }));
  const common = { interest: "wait", verdict: "v", counter: "c", missing: "m", next: "n" };
  assert.equal(shape.parse({ ...common, checks }).checks.length, 4);
});
