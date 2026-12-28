import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { attributed, companyCheck, contract, prompt, readReview } from "./contracts.ts";
import { permitted, shareReads, verify } from "./documents.mjs";
import { checkCompany, checkSection, readSection, sectionOf, stopOnRefusal } from "./finance.mjs";
import { requestContext } from "./market/discovery.mjs";
import { localReview } from "./market/expand.mjs";
import { fromResearch, withReview } from "./market/ideas.mjs";
import { indexClaims, resolveKey, reusable } from "./market/verification.mjs";
import { actions } from "./market/view.mjs";
import { saveResearch } from "./memory/ideas.mjs";
import { journal } from "./memory/journal.mjs";
import { paths, seed } from "./memory/watch.mjs";
import { ideaSummary } from "./report.mjs";
import { research } from "./research.mjs";
import { reviewArgs } from "./review.mjs";
import { stream } from "./runtime/codex.mjs";
import { secIdentity } from "./runtime/config.mjs";
import { hosted } from "./runtime/hosted.mjs";
import { researchRequest } from "./search.mjs";

// Small synthetic cases. No company, document or number here is real.
const url = "https://www.sec.gov/case";
const first = "2026-12-20T10:00:00.000Z",
  second = "2026-12-20T10:05:00.000Z";
const event = { id: "case", url, event: "synthetic event for tests", day: "2026-12-20" };
const claim = (key, quote, attrs = {}) => ({
  key,
  url,
  locator: "p1",
  quote,
  observation: `fact ${quote}`,
  ...attrs,
});
const idea = (symbol, evidence = [], attrs = {}) => ({
  symbol,
  product: "pump",
  sourceUrl: url,
  horizon: "rotation",
  role: "candidate",
  before: "old",
  surprise: "new",
  capture: `gain ${symbol}`,
  remaining: "left",
  trigger: "next filing",
  due: "2027-01-10",
  invalid: "cancel",
  rival: "",
  reason: "why",
  scope: "product",
  refs: [url],
  evidence,
  unconfirmed: `premise ${symbol}`,
  ...attrs,
});
const base = {
  thesis: "t",
  mechanism: "m",
  competing: "c",
  question: "",
  reason: "r",
  rotation: "s",
  growth: "l",
  invalid: "i",
  firms: [],
};
const round = (claims, ideas, at = first, question = "") => ({
  answer: { ...base, question, claims, ideas },
  receipt: { at, usage: { input_tokens: 5, output_tokens: 1 } },
});
const matched = (claims, digest = "v1") =>
  claims.map((c) => ({ ...c, proof: c.proof ?? { status: "match", digest, checked: first } }));
const packetOf = (rounds, { initial = null, cutoff = second } = {}) => {
  const claims = matched(indexClaims({ event, initial, rounds, cutoff }));
  return { claims, packet: fromResearch(event, rounds, claims, cutoff) };
};
const check = (id, attrs = {}) => ({
  id,
  counter: `${id} weak link`,
  next: "n",
  evidence: [],
  hold: "",
  ...attrs,
});

test("a second round reuses first-round evidence only by its explicit key", () => {
  const rounds = [
    round([claim("c1", "quote one"), claim("c2", "quote two")], [idea("AA", ["c1"]), idea("BB", ["c2"])]),
    round([claim("c1", "quote three")], [idea("AA", ["r1.c1", "c1"]), idea("BB", ["c2"])], second),
  ];
  const { packet } = packetOf(rounds);
  const [aa, bb] = packet.ideas;
  assert.deepEqual(aa.claimIds, ["r1.c1", "r2.c1"]);
  assert.deepEqual(
    aa.verification.evidence.map((e) => e.quote),
    ["quote one", "quote three"],
  );
  assert.deepEqual(aa.first, { round: 1, at: first });
  assert.deepEqual(aa.history[0].claimIds, ["r1.c1"]);
  // The bare name of another round is not guessed.
  assert.deepEqual(bb.claimIds, []);
  assert.deepEqual(bb.badEvidence, ["c2"]);
  assert.equal(bb.verification.status, "unverified");
});
test("two quotations at one address and quotations of another company stay apart", () => {
  const { claims, packet } = packetOf([
    round([claim("c1", "AA quote"), claim("c2", "BB quote")], [idea("AA", ["c1"]), idea("BB", ["c2"])]),
  ]);
  assert.equal(claims.length, 2);
  assert.deepEqual(
    packet.ideas.map((x) => x.verification.evidence.map((e) => e.quote)),
    [["AA quote"], ["BB quote"]],
  );
  const wrong = withReview(
    packet,
    claims,
    { checks: [check("h1", { evidence: [{ key: "e2", scope: "transaction" }] }), check("h2")] },
    second,
  );
  assert.equal(wrong.ideas[0].verification.status, "eventOnly");
  assert.equal(wrong.ideas[0].review.counter, "h1 weak link");
  assert.equal(wrong.reviewStats.unlinkedQuotes, 1);
});
test("repeated quotations keep one record and ambiguous names point to nothing", () => {
  const rounds = [
    round([claim("c1", "same"), claim("c1", "other"), claim("m1", "claimed market name")], []),
    round([claim("c9", "same")], [idea("AA", ["r1.c1", "c9", "m1"])], second),
  ];
  const { claims, packet } = packetOf(rounds);
  assert.equal(claims.length, 3);
  assert.equal(resolveKey(claims, "c1", 1), null);
  assert.equal(resolveKey(claims, "c9", 2).quote, "same");
  assert.deepEqual(packet.ideas[0].badEvidence, ["r1.c1", "m1"]);
  assert.ok(!reusable(claims).some((x) => x.key.includes("#")));
});
test("each quotation keeps its own aliases in either order, and place and version stay apart", () => {
  for (const [first1, second1] of [
    ["A", "B"],
    ["B", "A"],
  ])
    for (const repeated of ["A", "B"]) {
      const claims = indexClaims({
        event,
        rounds: [
          round([claim("x", first1), claim("y", second1)], []),
          round([claim("z", repeated)], [], second),
        ],
        cutoff: second,
      });
      assert.equal(claims.length, 2);
      assert.equal(resolveKey(claims, "z", 2).quote, repeated);
      assert.equal(resolveKey(claims, "r1.x", 2).quote, first1);
      assert.equal(resolveKey(claims, "r1.y", 2).quote, second1);
      assert.deepEqual(claims.map((c) => c.aliases).flat(), ["r2.z"]);
    }
  // The same words on two pages: each hypothesis keeps the page that it named.
  const rounds = [
    round(
      [claim("p", "same words"), claim("q", "same words", { locator: "p2" })],
      [idea("AA", ["p"]), idea("BB", ["q"])],
    ),
  ];
  const { claims, packet } = packetOf(rounds);
  assert.deepEqual(
    packet.ideas.map((x) => x.verification.evidence.map((e) => e.locator)),
    [["p1"], ["p2"]],
  );
  const data = { event, cut: event.day, rounds, claims, firms: [], selection: packet };
  assert.deepEqual(
    JSON.parse(reviewArgs(data)[1]).hypotheses.map((h) => h.evidence),
    [["e1"], ["e2"]],
  );
  const link = (key) =>
    withReview(packet, claims, { checks: [check("h2", { evidence: [{ key, scope: "company" }] })] }, second);
  assert.equal(link("e2").ideas[1].verification.status, "attributed");
  assert.equal(link("e1").ideas[1].verification.status, "eventOnly");
  assert.equal(link("e1").reviewStats.unlinkedQuotes, 1);
  // A market reading of an earlier version never answers for a quotation read later.
  const mixed = indexClaims({
    event,
    initial: market(),
    rounds: [round([claim("c1", "market quote", { locator: "" })], [])],
    cutoff: second,
  });
  assert.deepEqual(
    mixed.map((c) => [c.claimId, c.proof?.digest]),
    [
      ["m1", "v0"],
      ["r1.c1", undefined],
    ],
  );
});
test("future, withdrawn and differently dated evidence cannot support a hypothesis", () => {
  const rounds = [round([claim("c1", "quote one")], [idea("AA", ["c1"])])];
  const claims = matched(indexClaims({ event, rounds, cutoff: first }));
  const state = (docs, cutoff = second, revision) =>
    fromResearch(event, rounds, docs, cutoff, revision).ideas[0].verification.status;
  assert.equal(state(claims), "eventOnly");
  assert.equal(state(claims.map((c) => ({ ...c, knownAt: "2026-12-21T00:00:00Z" }))), "unverified");
  assert.equal(state(claims.map((c) => ({ ...c, revision: "withdrawal" }))), "unverified");
  assert.equal(state(claims, second, "correction"), "unverified");
  assert.equal(state(claims.map((c) => ({ ...c, event: "https://www.sec.gov/other" }))), "unverified");
});
const market = (attrs = {}) => ({
  eventKey: "E",
  revision: "new",
  source: url,
  url,
  quote: "market quote",
  observation: "reported",
  knownAt: "2026-12-20T08:00:00.000Z",
  proof: { status: "match", digest: "v0", checked: first },
  ...attrs,
});
test("market evidence is reused for the same event, before the cutoff, and never as attribution from a news host", () => {
  const rounds = [round([], [idea("AA", ["m1"])])];
  const at = (initial) => packetOf(rounds, { initial }).packet.ideas[0].verification;
  assert.equal(at(market()).status, "eventOnly");
  assert.equal(at(market()).evidence[0].version, "v0");
  for (const bad of [
    market({ source: "https://www.sec.gov/another" }),
    market({ revision: "correction" }),
    market({ knownAt: "2026-12-22T00:00:00Z" }),
    market({ quote: "" }),
  ])
    assert.equal(at(bad).status, "unverified");
  const { claims, packet } = packetOf(rounds, { initial: market({ eventOnly: true }) });
  const out = withReview(
    packet,
    claims,
    { checks: [check("h1", { evidence: [{ key: "e1", scope: "company" }] })] },
    second,
  );
  assert.equal(out.ideas[0].verification.status, "eventOnly");
  assert.equal(out.reviewStats.unlinkedQuotes, 1);
});
test("every input hypothesis keeps one state in the critique result", () => {
  const names = ["AA", "BB", "CC", "DD", "EE", "FF", "GG"];
  const { claims, packet } = packetOf([
    round(
      [],
      names.map((x) => idea(x)),
    ),
  ]);
  const answer = {
    checks: [
      check("h1"),
      check("h1"),
      check("h7", { next: " \n" }),
      check("h2", { counter: "", hold: "no product data" }),
      check("h3"),
      check("h3", { counter: "different" }),
      check("h4", { counter: " " }),
      check("h6", { counter: "판단 유보: 자료 없음" }),
      check("h9"),
      check("AA"),
    ],
  };
  const out = withReview(packet, claims, answer, second);
  assert.deepEqual(
    out.ideas.map((x) => [x.symbol, x.reviewState.status]),
    [
      ["AA", "reviewed"],
      ["BB", "held"],
      ["CC", "conflict"],
      ["DD", "empty"],
      ["EE", "missing"],
      ["FF", "held"],
      ["GG", "noNext"],
    ],
  );
  assert.deepEqual(
    out.ideas.map((x) => !!x.review),
    [true, false, false, false, false, false, false],
  );
  const { unknownIds, duplicates, ...stats } = out.reviewStats;
  const states = ["reviewed", "noNext", "held", "missing", "conflict", "empty", "notRun"];
  const counts = (x) => states.map((k) => x[k]);
  const sum = (x) => counts(x).reduce((n, v) => n + v, 0);
  assert.deepEqual([unknownIds, duplicates], [2, 2]);
  assert.deepEqual(counts(stats), [1, 1, 2, 1, 1, 1, 0]);
  assert.equal(sum(stats), stats.total);
  assert.match(ideaSummary(out), /반론 1 \/ 7 · 확인 사항 미기재 1 · 유보 2 · 응답 불완전 3</);
  assert.match(ideaSummary(out), /h7 weak link · 확인 사항 미기재/);
  const reversed = withReview(packet, claims, { checks: answer.checks.toReversed() }, second);
  assert.deepEqual(reversed.reviewStats, out.reviewStats);
  const silent = withReview(packet, claims, undefined, second, "독립 반론 응답 없음 · 사용 한도 소진");
  assert.equal(silent.ideas.length, 7);
  assert.ok(silent.ideas.every((x) => x.reviewState.status === "notRun"));
  assert.deepEqual([silent.reviewStats.notRun, sum(silent.reviewStats)], [7, 7]);
  assert.match(ideaSummary(silent), /반론 0 \/ 7 · 미실시 7</);
  assert.match(ideaSummary(silent), /미실시 · 독립 반론 응답 없음 · 사용 한도 소진/);
});
test("a bad quotation loses its link, a rebuttal survives, and no answer confirms a transaction", () => {
  const { claims, packet } = packetOf([round([claim("c1", "quote one")], [idea("AA", ["c1"])])]);
  const review = (evidence) => withReview(packet, claims, { checks: [check("h1", { evidence })] }, second);
  const bad = review([
    { key: "e7", scope: "product" },
    { key: "e1", scope: "transaction" },
  ]);
  assert.equal(bad.reviewStats.badQuotes, 1);
  assert.equal(bad.ideas[0].review.counter, "h1 weak link");
  assert.equal(bad.ideas[0].verification.status, "attributed");
  assert.ok(!bad.ideas[0].verification.evidence.some((e) => e.transaction));
  const unread = claims.map((c) => ({ ...c, proof: { status: "unavailable", reason: "HTTP 403" } }));
  const none = withReview(
    fromResearch(event, [round([claim("c1", "quote one")], [idea("AA", ["c1"])])], unread, second),
    unread,
    { checks: [check("h1", { evidence: [{ key: "e1", scope: "transaction" }] })] },
    second,
  );
  assert.equal(none.ideas[0].verification.status, "unverified");
  assert.match(ideaSummary(none), /원문 미대조 · HTTP 403/);
});
test("issuer-wide supply evidence attaches to the company, not to an unnamed product", () => {
  const issuer = idea("AA", ["c1"], { product: "", scope: "company" });
  const { claims, packet } = packetOf([round([claim("c1", "offering closed")], [issuer])]);
  const at = (scope) =>
    withReview(packet, claims, { checks: [check("h1", { evidence: [{ key: "e1", scope }] })] }, second)
      .ideas[0].verification.status;
  assert.equal(at("company"), "attributed");
  assert.equal(at("product"), "eventOnly");
});
test("one malformed critique row does not discard the others", () => {
  const good = check("h1");
  const out = readReview({
    interest: "strong",
    verdict: "v",
    checks: [good, { id: 3 }, "x", { ...check("h2"), evidence: [{ key: "e1", scope: "guess" }] }],
  });
  assert.deepEqual(
    out.checks.map((x) => x.id),
    ["h1", "h2"],
  );
  assert.deepEqual(out.checks[1].evidence, []);
  assert.equal(out.malformed, 3);
  assert.equal(out.interest, undefined);
  assert.throws(() => readReview({ verdict: "no rows" }));
});
test("only the evidence contract changes the request, and it names reusable sources", () => {
  const prior = { ...base, question: "q?", claims: [claim("c1", "secret first quote")] };
  const old = researchRequest(event, event.day, prior, false).request;
  assert.equal(old, prompt(event, event.day, prior));
  assert.match(old, /공시 URL 최대 2개/);
  const sources = reusable([
    { claimId: "r1.c1", url, observation: "short fact", proof: { status: "match" } },
    { claimId: "r1.c2", url, observation: "absent", proof: { status: "not-found" } },
  ]);
  const { request, shape } = researchRequest(event, event.day, prior, true, undefined, sources);
  assert.equal(shape, attributed);
  assert.match(request, /"key":"r1.c1".*"checked":true/);
  assert.doesNotMatch(request, /r1\.c2|secret first quote|최대 2개/);
});
const io = (answers, attrs = {}) => {
  const seen = { sources: [], verified: [], critics: 0, inputs: [] };
  let i = 0;
  return {
    seen,
    search: async (...a) => {
      seen.sources.push(a[5]);
      const next = answers[i++];
      if (next instanceof Error) throw next;
      return next;
    },
    checkCompany: async (f) => ({ ...f, values: null, status: "unavailable" }),
    checkSection: async () => null,
    verify: async (c) => {
      seen.verified.push(c.quote);
      return { status: "match", digest: "v1", checked: second };
    },
    critique: async (data) => {
      seen.critics++;
      const input = JSON.parse(reviewArgs(data)[1]);
      seen.inputs.push(input);
      return { answer: { checks: input.hypotheses.map((h) => check(h.id)) }, receipt: {} };
    },
    ...attrs,
  };
};
test("the full flow keeps every quotation, reads new ones once and critiques once", async () => {
  const three = ["c1", "c2", "c3"].map((k) => claim(k, `quote ${k}`));
  const run = io([
    round(three, [idea("AA", ["c3"]), idea("BB", ["m1"])], first, "follow?"),
    round([claim("c1", "quote c2"), claim("c2", "late quote")], [idea("AA", ["r1.c3", "c2"])], second),
  ]);
  const proof = { status: "match", digest: "v1", checked: first };
  const out = await research(event, event.day, false, run, null, market({ proof }));
  assert.deepEqual(run.seen.verified, ["quote c1", "quote c2", "quote c3", "late quote"]);
  assert.deepEqual(
    run.seen.sources.map((s) => s.map((x) => x.key)),
    [["m1"], ["m1", "r1.c1", "r1.c2", "r1.c3"]],
  );
  assert.equal(run.seen.critics, 1);
  const [input] = run.seen.inputs;
  assert.deepEqual(input.questions, ["follow?"]);
  assert.equal(input.excerpts.length, 5);
  assert.equal(new Set(input.excerpts.map((x) => x.quote)).size, 5);
  assert.equal(input.hypotheses[0].evidence.length, 2);
  assert.equal(out.contract, contract);
  assert.equal(out.selection.reviewStats.reviewed, 2);
  assert.equal(out.claims.find((c) => c.claimId === "r1.c2").aliases[0], "r2.c1");
});
test("evidence from after the investigation date or from another event or revision reaches no request", async () => {
  const answers = () => [
    round([claim("c1", "quote one")], [idea("AA", ["c1", "m1"])], first, "follow?"),
    round([], [idea("AA", ["r1.c1", "m1"])], second),
  ];
  const late = "2026-12-21T00:00:00.000Z";
  for (const [bad, keys] of [
    [{ knownAt: late }, []],
    [{ knownAt: "2099-01-01T00:00:00Z" }, []],
    [{ knownAt: null }, []],
    [{ knownAt: "yesterday" }, []],
    [{ source: "https://www.sec.gov/another" }, []],
    [{ revision: "correction" }, []],
    [{ revision: "withdrawal" }, []],
    [{ revision: undefined }, []],
    // Within the day, but later than the saved answer of the first round.
    [{ knownAt: "2026-12-20T10:01:00.000Z" }, ["m1"]],
  ]) {
    const run = io(answers());
    const out = await research(event, event.day, false, run, null, market(bad));
    assert.deepEqual(
      run.seen.sources.map((s) => s.map((x) => x.key)),
      [keys, ["r1.c1"]],
      JSON.stringify(bad),
    );
    assert.doesNotMatch(JSON.stringify(run.seen.inputs), /market quote/);
    assert.deepEqual(out.selection.ideas[0].badEvidence, ["m1"]);
    assert.ok(!out.claims.some((c) => c.claimId === "m1"));
    assert.ok(out.gaps.some((x) => x.startsWith("시장 근거 제외")));
  }
  // The last moment of the day is still inside.
  const run = io(answers());
  await research(event, event.day, false, run, null, market());
  assert.deepEqual(
    run.seen.sources[0].map((x) => x.key),
    ["m1"],
  );
});
test("one investigation never mixes two versions of a document", async () => {
  const rounds = () => [round([claim("c1", "quote one")], [idea("AA", ["c1", "m1"])])];
  const flow = async (again) => {
    const asked = [];
    const run = io(rounds(), {
      verify: async (c, _online, _allowed, _cut, _read, version) => {
        if (!version) return { status: "match", digest: "v1", checked: second };
        asked.push([c.claimId, version]);
        return again(c);
      },
    });
    const out = await research(event, event.day, false, run, null, market());
    const quotes = run.seen.inputs[0].excerpts.map((x) => x.quote);
    return { asked, quotes, proofs: out.claims.map((c) => [c.proof.status, c.proof.digest]) };
  };
  // The current copy still has the market quotation.
  const same = await flow(() => ({ status: "match", digest: "v2", checked: second }));
  assert.deepEqual(same.asked, [
    ["m1", "v1"],
    ["r1.c1", "v1"],
  ]);
  assert.deepEqual(same.proofs, [
    ["match", "v2"],
    ["match", "v2"],
  ]);
  // The current copy no longer has it.
  const gone = await flow((c) => ({
    status: c.claimId === "m1" ? "not-found" : "match",
    digest: "v2",
    checked: second,
  }));
  assert.deepEqual(gone.quotes, ["quote one"]);
  // No second look is possible: only the newest version keeps its result.
  const blind = await flow(() => ({ status: "unavailable", reason: "timeout" }));
  assert.deepEqual(blind.quotes, ["quote one"]);
  assert.deepEqual(blind.proofs, [
    ["unavailable", "v0"],
    ["match", "v1"],
  ]);
});
test("hypotheses without any source still get one rebuttal; an empty list gets none", async () => {
  const some = io([round([], [idea("AA", [], { role: "lead" })])]);
  const out = await research(event, event.day, false, some);
  assert.equal(some.seen.critics, 1);
  assert.equal(out.selection.ideas[0].review.counter, "h1 weak link");
  assert.equal(out.selection.ideas[0].verification.status, "unverified");
  const none = io([round([claim("c1", "quote one")], [])]);
  await research(event, event.day, false, none);
  assert.equal(none.seen.critics, 0);
});
test("a held budget keeps the hypotheses and names the reason", async () => {
  for (const [message, expected] of [
    ["optional hold · 운영 예산 우선", /추가 조사 예산 보류/],
    ["Codex quota", /사용 한도 소진/],
    ["unsettled call", /이전 사용량 확인 필요/],
    ["Codex time limit", /시간 초과/],
  ]) {
    const run = io([round([], [idea("AA"), idea("BB")])], {
      critique: async () => {
        throw Error(message);
      },
    });
    const out = await research(event, event.day, false, run);
    assert.equal(out.selection.ideas.length, 2);
    assert.match(out.gaps.at(-1), expected);
    assert.match(out.selection.ideas[1].reviewState.reason, expected);
  }
});
test("an unread market document gets one new attempt and an unread filing keeps both reasons", async () => {
  const run = io([round([claim("c1", "quote one")], [idea("AA", ["c1", "m1"])])], {
    verify: async (c) =>
      c.claimId === "m1"
        ? { status: "match", digest: "v2", checked: first }
        : { status: "unavailable", reason: "timeout" },
    checkSection: async () => ({ status: "unavailable", reason: "발행사 매핑 미확인" }),
  });
  const out = await research(
    event,
    event.day,
    false,
    run,
    null,
    market({ proof: { status: "unavailable", reason: "timeout" } }),
  );
  assert.equal(out.claims[0].proof.digest, "v2");
  assert.deepEqual(out.claims[1].proof, {
    status: "unavailable",
    reason: "timeout",
    section: "발행사 매핑 미확인",
  });
});
test("a refusal keeps its reason and is neither repeated nor worked around", async () => {
  for (const reason of ["HTTP 403 · SEC 식별 정보 미설정", "HTTP 429", "HTTP 429 · 추가 요청 중단"]) {
    let sections = 0;
    const run = io([round([claim("c1", "quote one")], [idea("AA", ["c1"])])], {
      verify: async (c) => {
        run.seen.verified.push(c.claimId);
        return { status: "unavailable", reason };
      },
      checkSection: async () => {
        sections++;
        return { status: "match" };
      },
    });
    const initial = market({ proof: { status: "unavailable", reason } });
    const out = await research(event, event.day, false, run, null, initial);
    assert.deepEqual([sections, run.seen.verified], [0, ["r1.c1"]]);
    assert.deepEqual(
      out.claims.map((c) => c.proof),
      [
        { status: "unavailable", reason },
        { status: "unavailable", reason },
      ],
    );
    assert.match(ideaSummary(out.selection), new RegExp(`원문 미대조 · ${reason}`));
  }
  // The substitute source refuses once and is not asked for the next filing.
  let asked = 0;
  const run = io([round([claim("c1", "quote one"), claim("c2", "quote two")], [idea("AA", ["c1"])])], {
    verify: async () => ({ status: "unavailable", reason: "timeout" }),
    checkSection: async () => {
      asked++;
      return { status: "unavailable", reason: "공시 항목 조회 거부 · HTTP 429", refused: true };
    },
  });
  const out = await research(event, event.day, false, run);
  assert.equal(asked, 1);
  assert.deepEqual(
    out.claims.map((c) => c.proof.section),
    ["공시 항목 조회 거부 · HTTP 429", "공시 항목 조회 거부 · HTTP 429 · 추가 요청 중단"],
  );
  // The filing client would wait and ask again by itself. The wrapper ends it at the first refusal.
  for (const status of [403, 429]) {
    let sent = 0;
    const access = stopOnRefusal(async () => {
      sent++;
      return new Response("{}", { status, headers: { "Retry-After": "0" } });
    });
    const { TauricClient } = await import("../../dist/data/tauric/client.js");
    const client = new TauricClient({ apiKey: "k", fetch: access.fetch });
    const target = { symbol: "AA", accession: "0000012345-26-000001", section: "business" };
    await assert.rejects(client.filingSection(target, {}));
    assert.deepEqual([sent, access.reason], [1, `HTTP ${status}`]);
  }
});
test("one host is not asked again after it refused, and other hosts still are", async () => {
  for (const status of [403, 429]) {
    const asked = [];
    const read = shareReads(async (u) => {
      asked.push(u.href);
      if (u.host === "www.sec.gov") throw Error(`HTTP ${status}`);
      return { pages: [] };
    });
    const results = await Promise.allSettled(
      ["https://www.sec.gov/a", "https://www.sec.gov/b", "https://ibm.com/c"].map((x) => read(new URL(x))),
    );
    assert.deepEqual(asked.toSorted(), ["https://ibm.com/c", "https://www.sec.gov/a"]);
    assert.deepEqual(
      results.map((x) => x.reason?.message),
      [`HTTP ${status}`, `HTTP ${status} · 추가 요청 중단`, undefined],
    );
  }
});
test("documents are read once per run, failures are shared, and the page is not a part of the address", async () => {
  let loads = 0;
  const read = shareReads(async (u) => {
    loads++;
    if (u.pathname === "/bad") throw Error("HTTP 503");
    return { pages: ["a public sentence with enough words here"], digest: "d", kind: "pdf", url: u.href };
  });
  const a = new URL(url);
  assert.equal(await read(a), await read(new URL(url)));
  const bad = new URL("https://www.sec.gov/bad");
  await Promise.all([assert.rejects(read(bad)), assert.rejects(read(bad))]);
  assert.equal(loads, 2);
  assert.ok(permitted("https://investor.fb.com/a?id=2#page=3"));
  for (const x of ["http://sec.gov/a", "https://sec.gov:444/a", "https://news.example/a", "nothing"])
    assert.ok(!permitted(x));
  // Offline there is no saved copy. That is an access problem, not a missing quotation.
  const out = await verify({ url, quote: "a public sentence with enough words" }, false);
  assert.deepEqual(out, { status: "unavailable", reason: "not cached: document" });
});
test("the document reader names its failures and sends the SEC identity to SEC only", () => {
  const code = [
    "import importlib.util,sys,json",
    "s=importlib.util.spec_from_file_location('d',sys.argv[1]);d=importlib.util.module_from_spec(s);s.loader.exec_module(d)",
    "out=[d.agent('www.sec.gov','ID x'),d.agent('sec.gov.example','ID x'),d.agent('www.sec.gov',''),d.CURL[28],d.CURL[63]]",
    "for f in (lambda:d.readable([' ','']),lambda:d.fetch('https://other.example/a',['sec.gov'],'ID x')):",
    "  try:f()",
    "  except ValueError as e:out.append(str(e))",
    "print(json.dumps(out))",
  ].join("\n");
  const file = new URL("./runtime/document.py", import.meta.url).pathname;
  const run = spawnSync("python3", ["-B", "-I", "-c", code, file], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  const [own, other, missing, ...rest] = JSON.parse(run.stdout);
  assert.equal(own, "ID x");
  assert.equal(other, missing);
  assert.deepEqual(rest, ["timeout", "size", "extract", "domain"]);
});
test("SEC identity comes from settings only and malformed values stay absent", (t) => {
  const home = mkdtempSync(join(tmpdir(), "ta-sec-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const read = () => secIdentity({ TRADINGAGENTS_HOME: home });
  const write = (userAgent) =>
    writeFileSync(join(home, "config.json"), JSON.stringify({ discovery: { sec: { userAgent } } }));
  assert.equal(read(), "");
  write("Sample Reader contact@example.invalid");
  assert.equal(read(), "Sample Reader contact@example.invalid");
  for (const bad of ["a\nHost: b", "", 7, "x".repeat(300)]) {
    write(bad);
    assert.equal(read(), "");
  }
});
test("a filing is matched by issuer and item, and exhibits never become the business section", async () => {
  const c = {
    url: "https://www.sec.gov/Archives/edgar/data/12345/000001234526000001/a.htm",
    quote: "x",
    locator: "Item 1",
  };
  assert.equal(
    (await checkSection(c, [{ symbol: "AA", values: null }], event.day, false)).reason,
    "발행사 매핑 미확인",
  );
  assert.equal(
    (await checkSection({ ...c, locator: "10-K" }, [{ symbol: "AA", cik: 12345 }], event.day, false)).reason,
    "항목 미확인",
  );
  assert.equal(
    (await checkSection(c, [{ symbol: "AA", cik: 12345 }], event.day, false)).reason,
    "공시 항목 조회 실패",
  );
  assert.equal(await checkSection({ ...c, url: "https://ibm.com/a" }, [], event.day, false), null);
  for (const [locator, section] of [
    ["Item 1A Risk Factors", "risk_factors"],
    ["Item 1. Business", "business"],
    ["MD&A", "mdna"],
    ["Exhibit 99.1 business update", null],
    ["Notes to financial statements", null],
    ["첨부 1 Business", null],
    ["10-K p.4", null],
  ])
    assert.equal(sectionOf(locator), section, locator);
});
test("a section answers only for the very document that the quotation names", async () => {
  const folder = "https://www.sec.gov/Archives/edgar/data/12345/000001234526000001/";
  const quote = "the company sells pumps to many customers";
  const target = { section: "business", filer: 12345, accession: "0000012345-26-000001", name: "a10k.htm" };
  const read = (attrs, name = target.name) =>
    readSection({ ...target, name }, quote, second, async () => ({
      section: "business",
      content: `Item 1. Business. In general ${quote} today.`,
      state: "available",
      accession: target.accession,
      cik: "0000012345",
      point_in_time: { known_at: second },
      accepted_at: first,
      form: "10-K",
      url: `${folder}a10k.htm`,
      next_cursor: null,
      ...attrs,
    }));
  assert.equal((await read({})).status, "match");
  assert.equal((await read({ url: folder.replace("gov/", "gov/ix?doc=/") + "A10K.htm" })).status, "match");
  // The locator says Item 1, but the address names an exhibit, a data page or a list of files.
  for (const name of ["a10kex991.htm", "exhibit99-1.htm", "R2.htm", "0000012345-26-000001-index.htm"])
    await assert.rejects(read({}, name.toLowerCase()), /document mismatch/);
  for (const url of [folder, `${folder}0000012345-26-000001-index.htm`, "", null])
    await assert.rejects(read({ url }), /document mismatch/);
  for (const attrs of [{ accession: "0000012345-26-000002" }, { cik: "7" }, { state: "by_reference" }])
    await assert.rejects(read(attrs), /section mismatch/);
});
test("search receipts keep opened and cited addresses without treating them as proof", async () => {
  const s = stream();
  const item = (action) =>
    s.push(JSON.stringify({ type: "item.completed", item: { type: "web_search", action } }));
  item({ type: "search", query: "q" });
  item({ type: "open_page", url });
  item({ type: "open_page", url: "http://insecure.example/" });
  item(undefined);
  s.push(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "{}" } }));
  const { receipt } = s.finish({ parse: (x) => x }, true, 0);
  assert.equal(receipt.searches, 4);
  assert.deepEqual(receipt.citations, [{ url, kind: "opened" }]);

  const claude = {
    stop_reason: "end_turn",
    usage: { input_tokens: 1, output_tokens: 1 },
    content: [
      { type: "server_tool_use", name: "web_search" },
      { type: "web_search_tool_result", content: [{ type: "web_search_result", url, title: "T" }] },
      {
        type: "text",
        text: "{}",
        citations: [{ type: "web_search_result_location", url, title: "T", cited_text: "some words" }],
      },
    ],
  };
  const gemini = {
    status: "completed",
    usage: { total_tokens: 2, total_input_tokens: 1 },
    steps: [
      { type: "google_search_call" },
      { type: "google_search_result", result: [{}] },
      {
        type: "model_output",
        content: [{ type: "text", text: "{}", annotations: [{ type: "url_citation", url, title: "T" }] }],
      },
    ],
  };
  const shape = (await import("zod")).z.looseObject({});
  const call = async (provider, body) =>
    (await hosted({ provider, model: "m" }, "k", "p", shape, {}, async () => Response.json(body))).receipt
      .citations;
  assert.deepEqual(await call("claude", claude), [
    { url, kind: "cited", title: "T", quote: "some words" },
    { url, kind: "listed", title: "T" },
  ]);
  assert.deepEqual(await call("gemini", gemini), [{ url, kind: "cited", title: "T" }]);
});
const caseOf = async (attrs = {}) =>
  research(
    event,
    event.day,
    false,
    io([round([claim("c1", "quote one")], [idea("AA", ["c1"]), idea("BB")])], attrs),
  );
test("a changed reading is a new version on the same day; a retry clock is not", async () => {
  const db = journal(":memory:", 7);
  const verifyAs = (digest, checked = first, status = "match") => ({
    verify: async () => ({ status, digest, checked }),
  });
  const a = await caseOf(verifyAs("v1"));
  const id = saveResearch(db, a, second);
  assert.equal(saveResearch(db, await caseOf(verifyAs("v1", second)), second), id);
  const retry = structuredClone(a);
  retry.rounds[0].receipt.at = second;
  assert.equal(saveResearch(db, retry, second), id);
  assert.notEqual(saveResearch(db, await caseOf(verifyAs("v2")), second), id);
  assert.notEqual(saveResearch(db, await caseOf(verifyAs(undefined, first, "unavailable")), second), id);
  assert.equal(db.get("select count(*) n from idea_runs").n, 3);
  db.close();
});
test("an incomplete rebuttal and an unasked one stay different on the page, in storage and in counts", async () => {
  const plan = {
    rows: [{ symbol: "AA", disposition: "hypothesis" }],
    selected: [{ symbol: "AA", product: "pump", branch: "b" }],
    routes: [{ id: "b", horizon: "rotation" }],
    gaps: [],
  };
  const noNext = await caseOf({
    critique: async () => ({ answer: { checks: [check("h1", { next: "  " }), check("h2")] }, receipt: {} }),
  });
  const notRun = await caseOf({
    critique: async () => {
      throw Error("Codex quota");
    },
  });
  for (const [out, state, counts, counter] of [
    [noNext, "noNext", { reviewed: 1, noNext: 1, notRun: 0 }, "h1 weak link · 확인 사항 미기재"],
    [
      notRun,
      "notRun",
      { reviewed: 0, noNext: 0, notRun: 2 },
      "기업 반론 미실시 · 독립 반론 응답 없음 · 사용 한도 소진",
    ],
  ]) {
    const db = journal(":memory:", 7);
    const id = saveResearch(db, out, second);
    const saved = JSON.parse(
      db.get("select body from idea_choices where run=? and json_extract(body,'$.symbol')='AA'", id).body,
    );
    assert.deepEqual([saved.review, saved.reviewState.status], [null, state]);
    const { reviewStats } = JSON.parse(db.get("select receipt from idea_runs where id=?", id).receipt);
    for (const [k, n] of Object.entries(counts)) assert.equal(reviewStats[k], n, k);
    seed(db, { created: second, cases: [out] }, "k");
    const [aa] = paths(db);
    assert.deepEqual([aa.counter, aa.next], [counter, "next filing"]);
    db.close();
    const [q] = localReview(plan, out.selection, [], second).queries;
    assert.deepEqual([q.reviewed, q.noNext, q.notRun], [0, counts.noNext, state === "notRun" ? 1 : 0]);
  }
});
test("private monitor and page distinguish a held judgment from a missing one", async () => {
  const out = await caseOf({
    critique: async () => ({
      answer: { checks: [check("h1", { counter: "", hold: "<b>no data</b>", next: "watch filing" })] },
      receipt: {},
    }),
  });
  const db = journal(":memory:", 7);
  seed(db, { created: second, cases: [out] }, "k");
  const [aa, bb] = paths(db);
  assert.equal(aa.counter, "판단 유보 · <b>no data</b>");
  assert.equal(aa.next, "watch filing");
  assert.equal(bb.counter, "기업 반론 미검토");
  db.close();
  const html = ideaSummary(out.selection);
  assert.match(html, /판단 유보 · &lt;b&gt;no data/);
  assert.match(html, /반론　미응답/);
  assert.match(html, /미확인 전제　premise AA/);
  assert.doesNotMatch(html, /<b>no data/);
  // Market ideas have not reached the critique stage.
  assert.match(ideaSummary(fromResearch(event, out.rounds, out.claims, second)), /기업별 반론 미실시/);
});
test("local review counts rebuttals and source links separately", async () => {
  const { selection } = await caseOf();
  const plan = {
    rows: [{ symbol: "AA", disposition: "hypothesis" }],
    selected: [{ symbol: "AA", product: "pump", branch: "b" }],
    routes: [{ id: "b", horizon: "rotation" }],
    gaps: [],
  };
  const [q] = localReview(plan, selection, [], second).queries;
  assert.deepEqual([q.reviewed, q.attributed, q.status], [1, 0, "unresolved"]);
});
test("a private market handoff reaches the same event only and ends with a later withdrawal", () => {
  const db = journal(":memory:", 7);
  const news = {
    url,
    date: event.day,
    headline: "synthetic",
    fact: "event reported",
    quote: "market quote",
    eventKey: "E",
    impact: "i",
    route: "discovery",
    revision: "new",
    symbols: ["AA"],
    proof: { status: "match", digest: "v0" },
  };
  const selection = { ideas: [], followups: [], candidates: [] };
  const [task] = actions({ news: [news], selection, recorded: first });
  assert.equal(task.payload.evidence.knownAt, first);
  assert.doesNotMatch(JSON.stringify(task.payload.incident), /market quote|digest/);
  assert.equal(actions({ news: [news] })[0].payload.evidence, undefined);
  assert.equal(actions({ news: [news] })[0].id, task.id);
  const view = (id, at, rows) =>
    db.run(
      "INSERT INTO market_views VALUES(?,?,?,?,?,?)",
      id,
      at.slice(0, 10),
      at,
      at,
      null,
      JSON.stringify({ news: rows }),
    );
  view("one", first, [news]);
  db.run(
    "INSERT INTO market_actions(id,view_id,kind,payload) VALUES(?,?,?,?)",
    task.id,
    "one",
    task.kind,
    JSON.stringify(task.payload),
  );
  const { incident } = task.payload;
  assert.equal(requestContext(db, incident).evidence.quote, "market quote");
  assert.equal(requestContext(db, { ...incident, event: "another event text" }).evidence, undefined);
  view("two", "2026-12-21T10:00:00.000Z", [
    { ...news, url: "https://www.sec.gov/new", revision: "withdrawal", replacesUrl: url },
  ]);
  assert.equal(requestContext(db, incident).evidence, undefined);
  db.close();
});

const filing = "https://www.sec.gov/Archives/edgar/data/12345/000001234526000001/main.htm";
const words = "the company sells pumps to many customers";
const filingClaim = (locator = "10-K Item 1", key = "c1", quote = words) =>
  claim(key, quote, { url: filing, locator });
const lead = (symbol = "PEG", attrs = {}) => idea(symbol, ["c1", "c2"], { role: "lead", ...attrs });
async function filingRun({
  rows = [filingClaim()],
  ideas = [lead()],
  reason = "HTTP 403",
  reply = () => ({}),
  initial = null,
  finance = false,
  more,
  company,
} = {}) {
  const { TauricClient } = await import("../../dist/data/tauric/client.js");
  const requests = [],
    saved = [];
  const run = io([round(rows, ideas, first, more ? "more" : ""), more], {
    checkSection,
    ...(finance ? { checkCompany } : company ? { checkCompany: async () => company } : {}),
    verify: async (c) => {
      run.seen.verified.push(c.claimId);
      return { status: "unavailable", reason };
    },
    tauric: {
      cache: async (_key, _online, produce) => {
        const result = await produce();
        saved.push(result);
        return result;
      },
      client: (fetch) => new TauricClient({ apiKey: "test", fetch }),
      send: async (req) => {
        const u = new URL(req.url);
        requests.push(u.pathname);
        if (u.searchParams.has("after"))
          return Response.json(
            {
              error: {
                code: "invalid_request",
                retry: "change_request",
                message: "`after` is not a parameter of this operation; use `cursor`.",
              },
            },
            { status: 422 },
          );
        const update = reply(requests.length, u.searchParams.get("cursor"));
        if (typeof update === "number")
          return Response.json(
            { error: { code: "rate_limit_exceeded", retry: "later", message: "limit" } },
            { status: update, headers: { "Retry-After": "0" } },
          );
        return Response.json({
          object: "filing_section",
          instrument: {
            key: "security:PEG",
            name: null,
            currency: null,
            price_scale: null,
            price_precision: null,
            classification: null,
            venue: null,
            exchange_name: null,
            continuous: null,
            listing: null,
            field_states: {},
          },
          point_in_time: {
            known_at: u.searchParams.get("known_at"),
            basis: {},
            since: null,
            recorded_since: null,
            complete: null,
            evidence: null,
            historical_vintages: null,
            segments: null,
            uncertain: null,
          },
          accession: "0000012345-26-000001",
          cik: "0000012345",
          url: filing,
          form: "10-K",
          filed: null,
          report_date: null,
          accepted_at: "2026-12-19T00:00:00Z",
          section: u.pathname.split("/").at(-1),
          state: "available",
          content: words,
          chars: words.length,
          field_states: {},
          next_cursor: null,
          ...update,
        });
      },
    },
  });
  const result = await research(event, event.day, false, run, null, initial);
  return { requests, saved, seen: run.seen, proofs: result.claims.map((c) => c.proof) };
}
test("SEC 403 shares a filing section across quotations, not across items", async () => {
  const { requests, proofs, saved } = await filingRun({
    rows: [
      filingClaim(),
      filingClaim("10-K Item 1", "c2", "company sells pumps to many customers"),
      filingClaim("10-K Item 7", "c3"),
    ],
    ideas: [lead("PEG", { evidence: ["c1", "c2", "c3"] })],
  });
  assert.equal(requests.length, 2);
  assert.ok(
    proofs.every((p) => p.status === "match" && p.reason === "HTTP 403"),
    JSON.stringify(proofs),
  );
  assert.ok(!JSON.stringify(saved).includes(words));
});
test("SEC refusal rules distinguish inherited 403, 429, ineligible forms and other hosts", async () => {
  for (const reason of ["HTTP 429", "HTTP 429 · 추가 요청 중단"])
    assert.equal((await filingRun({ reason })).requests.length, 0);
  for (const locator of [
    "Item 1.01",
    "Item 2.02",
    "Item 7.01",
    "8-K MD&A",
    "10-K Item 2",
    "10-Q Item 1",
    "10-Q Part II Item 2",
  ]) {
    const { requests, proofs } = await filingRun({ rows: [filingClaim(locator)] });
    assert.equal(requests.length, 0);
    assert.equal(proofs[0].section, "대체 조회 대상 아님");
  }
  assert.equal(
    (await filingRun({ rows: [claim("c1", words, { url: "https://ibm.com/report" })] })).requests.length,
    0,
  );
  for (const [symbol, locator, form, role] of [
    ["PEG", "10-K Item 1A", "10-K", "lead"],
    ["LEU", "10-Q Item 2", "10-Q", "lead"],
    ["BMY", "10-Q/A Item 2", "10-Q/A", "comparisonOnly"],
  ]) {
    const { requests, proofs } = await filingRun({
      reason: "HTTP 403 · SEC 식별 정보 미설정 · 추가 요청 중단",
      rows: [filingClaim(locator)],
      ideas: [lead(symbol, { role })],
      reply: () => ({ form }),
    });
    assert.equal(requests.length, 1);
    assert.ok(requests[0].includes(`/${symbol}/`));
    assert.equal(proofs[0].status, "match");
  }
});
test("market refusal reaches the fallback without another direct SEC request", async () => {
  const initial = market({
    url: filing,
    quote: words,
    locator: "10-K Item 1",
    proof: { status: "unavailable", reason: "HTTP 403" },
  });
  const { requests, proofs, seen } = await filingRun({
    initial,
    ideas: [lead("PEG", { evidence: ["m1", "c1"] })],
  });
  assert.equal(seen.verified.length, 0);
  assert.equal(requests.length, 1);
  assert.equal(proofs[0].via, "Tauric");
  const noLocator = await filingRun({
    initial: { ...initial, locator: "" },
    ideas: [lead("PEG", { evidence: ["m1"] })],
  });
  assert.equal(noLocator.requests.length, 1);
  assert.equal(noLocator.proofs[0].via, "Tauric");
  const limited = await filingRun({
    initial: { ...initial, proof: { status: "unavailable", reason: "HTTP 429" } },
  });
  assert.deepEqual([limited.requests.length, limited.seen.verified.length], [0, 0]);
  assert.equal(
    (
      await filingRun({
        initial: { ...initial, eventOnly: true },
        rows: [],
        ideas: [lead("PEG", { evidence: ["m1"] })],
      })
    ).requests.length,
    0,
  );
});
for (const reason of ["HTTP 403", "HTTP 429"]) {
  test(`market ${reason} applies only to the same SEC document during verification and version checks`, async () => {
    const initial = market({ url: filing, proof: { status: "unavailable", reason } });
    const other = filing.replace("/12345/", "/777/");
    const rows = [
      claim("c1", "same filing", { url: `${filing}#part` }),
      claim("c2", "other filer", { url: other }),
      claim("c3", "other accession", { url: filing.replace("26000001", "26000002") }),
      claim("c4", "other file", { url: filing.replace("main.htm", "ex99.htm") }),
      claim("c5", "second quote", { url: other }),
    ];
    const calls = [];
    const run = io([round(rows, [])], {
      verify: async (c, _online, _allowed, _cut, _read, version) => {
        calls.push([c.claimId, version]);
        const old = c.claimId === "r1.c2" && !version;
        return { status: "match", digest: old ? "v1" : "v2", checked: old ? first : second };
      },
    });
    const out = await research(event, event.day, false, run, null, initial);
    assert.deepEqual(calls, [
      ["r1.c2", undefined],
      ["r1.c3", undefined],
      ["r1.c4", undefined],
      ["r1.c5", undefined],
      ["r1.c2", "v2"],
      ["r1.c5", "v2"],
    ]);
    assert.equal(out.claims[1].proof.reason, `${reason} · 추가 요청 중단`);
    assert.ok(out.claims.slice(2).every((c) => c.proof.digest === "v2"));
    const late = io([round([rows[0]], [])]);
    await research(event, event.day, false, late, null, { ...initial, knownAt: second });
    assert.deepEqual(late.seen.verified, ["same filing"]);
  });
}
test("issuer ambiguity blocks lookup unless a known filer resolves it", async () => {
  const ideas = [lead(), lead("LEU")];
  const a = await filingRun({ ideas });
  assert.equal(a.requests.length, 0);
  assert.equal(a.proofs[0].section, "발행사 종목 불명확");
  const b = await filingRun({ ideas: [idea("AA", ["c1"]), ...ideas], company: { symbol: "AA", cik: 12345 } });
  assert.match(b.requests[0], /\/AA\//);
  assert.equal((await filingRun({ ideas: [lead(), lead("LEU", { role: "rejected" })] })).requests.length, 1);
});
for (const last of [2, 3]) {
  test(`filing quotes on page ${last} match in exactly ${last} requests with shared pages`, async () => {
    const cursors = [];
    const other = "customers continued to buy pumps during the quarter";
    const result = await filingRun({
      rows: [filingClaim(), filingClaim("10-K Item 1", "c2", other)],
      reply: (i, cursor) => {
        cursors.push(cursor);
        return i === last
          ? { content: `${words}. ${other}` }
          : { content: "opening text. ", next_cursor: `page${i + 1}` };
      },
    });
    assert.equal(result.requests.length, last);
    assert.deepEqual(cursors, [null, "page2", "page3"].slice(0, last));
    assert.equal(result.proofs.length, 2);
    assert.ok(result.proofs.every((p) => p.status === "match" && p.via === "Tauric"));
  });
}
test("a quote on page two cannot match another accession, file, section or form", async () => {
  for (const update of [
    { accession: "0000012345-26-000002" },
    { url: filing.replace("main", "ex99") },
    { section: "mdna" },
    { form: "10-Q" },
  ]) {
    const result = await filingRun({
      reply: (i) => (i === 1 ? { content: "opening text. ", next_cursor: "page2" } : update),
    });
    assert.equal(result.requests.length, 2);
    assert.equal(result.proofs[0].status, "unavailable");
    assert.equal(
      result.proofs[0].section,
      update.url ? "인용한 문서와 공시 본문이 다름" : "공시 항목 불일치",
    );
  }
});
test("three pages are shared, truncated sections are not negative proof", async () => {
  const a = await filingRun({
    rows: [filingClaim(), filingClaim("10-K Item 1", "c2", "different quote about the company")],
    reply: (i) => ({ content: "something else ", next_cursor: String(i) }),
  });
  assert.equal(a.requests.length, 3);
  assert.ok(a.proofs.every((p) => p.section === "공시 항목 일부만 확인"));
});
test("refusals from either Tauric path stop every later request", async () => {
  for (const status of [403, 429])
    for (const before of [true, false]) {
      const a = await filingRun({
        finance: true,
        ideas: before ? [idea("PEG", ["c1"]), idea("AA", ["c1"])] : [lead()],
        more: round([], [idea("BB", [])], second),
        reply: () => status,
      });
      assert.equal(a.requests.length, 1);
      assert.equal(a.requests[0].includes("/sections/"), !before);
      assert.match(a.proofs[0].section, new RegExp(`HTTP ${status}`));
    }
});
test("a different issuer, accession, file, item or form cannot prove a quotation", async () => {
  for (const update of [
    { cik: "0000000007" },
    { accession: "0000012345-26-000002" },
    { url: filing.replace("/12345/", "/77/") },
    { url: filing.replace("main", "ex99") },
    { section: "mdna" },
    { form: "8-K" },
    { form: "10-Q" },
  ]) {
    const a = await filingRun({ reply: () => update });
    assert.equal(a.requests.length, 1);
    assert.notEqual(a.proofs[0].status, "match", JSON.stringify(update));
  }
});

test("a 144k first search skips follow-up with a gap but still runs the counter", async () => {
  const db = journal(":memory:");
  let searches = 0,
    counters = 0;
  const run = io([], {
    search: async () => {
      const key = `s${++searches}`;
      db.charge(key, "search", "one", event.day);
      db.settle(key, { receipt: { usage: { input: 144000, output: 0 } } });
      return round([], [lead()], first, "more");
    },
    critique: async () => {
      db.charge("counter", "counter", "one", event.day);
      counters++;
      return { answer: { checks: [check("h1")] } };
    },
  });
  const result = await research(event, event.day, false, run);
  assert.deepEqual([searches, counters], [2, 1]);
  assert.ok(result.gaps.includes("후속 조사 · 일일 조사 한도"));
  db.close();
});

test("new critiques reject transaction in schema and prompt but archived links remain readable", () => {
  const row = check("h1", { evidence: [{ key: "e1", scope: "transaction" }] });
  assert.equal(companyCheck.safeParse(row).success, false);
  assert.equal(readReview({ checks: [row] }).checks[0].evidence[0].scope, "transaction");
  assert.deepEqual(readReview({ checks: [row] }, false).checks[0].evidence, []);
  const rounds = [round([], [lead()])];
  const { packet, claims } = packetOf(rounds);
  assert.doesNotMatch(reviewArgs({ selection: packet, rounds, claims, firms: [] })[0], /transaction/);
});
test("model linkage is scoped to the product and never counts as checked without confirmation", () => {
  const { packet, claims } = packetOf([round([claim("c1", words)], [idea("AA", ["c1"])])]);
  const plan = {
    rows: [],
    selected: [{ symbol: "AA", product: "pump", branch: "b" }],
    routes: [{ id: "b", horizon: "rotation" }],
  };
  for (const [scope, expected] of [
    ["company", "unresolved"],
    ["product", "linked"],
    ["transaction", "unresolved"],
  ]) {
    const result = withReview(
      packet,
      claims,
      { checks: [check("h1", { evidence: [{ key: "e1", scope }] })] },
      second,
    );
    assert.match(ideaSummary(result), /문구 일치 · 모델이 연결/);
    if (scope === "company") assert.match(ideaSummary(result), /기업 단위만/);
    const q = localReview(plan, result, [], second).queries[0];
    assert.equal(q.status, expected);
    assert.equal(q.linked, Number(expected === "linked"));
    const v = result.ideas[0].verification;
    v.status = "transaction";
    v.evidence[0].transaction = true;
    assert.equal(localReview(plan, result, [], second).queries[0].status, "checked");
  }
});
