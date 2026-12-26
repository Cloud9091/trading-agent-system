import { strict as assert } from "node:assert";
import { test } from "node:test";
import { hash, peers } from "../domain.ts";
import { checks, direct } from "./examples.ts";
import { type Finding, track } from "./followup.ts";
import { product } from "./inputs.ts";
import { assess, choose, diligenceAt, empty, type Metrics, type Proof, type Screen } from "./logic.ts";
import { first } from "./measure.ts";
import { neutral, type Observation, observation, type Pair, prompt, scenarios } from "./types.ts";

const x = checks[0] as Observation;
const dates = Array.from({ length: 300 }, (_, i) =>
  new Date(Date.parse("2026-01-01") + i * 86400000).toISOString().slice(0, 10),
);
const tape = Object.fromEntries(
  dates.map((d, i) => [d, { SPY: 100, ...Object.fromEntries(peers.map((k, j) => [k, 100 + i / (j + 1)])) }]),
);
const pair: Pair = {
  keys: ["a", "b", "c"],
  idea: {
    earnings: "unknown",
    market: "unknown",
    adoption: "unknown",
    topic: "검사 장비",
    change: "검사 병목",
    mechanism: "외주 구매 가설",
    alternative: "자체 처리",
    rotation: "부품 수요 감소",
    growth: "보급 증가",
    invalid: "취소",
  },
  critic: { verdict: "consider", proxy: "none", fit: "none", counter: "유휴 장비", test: "발주서" },
  conditions: scenarios.parse(
    JSON.parse(
      '{"earnings":{"if":"계약","then":"up"},"market":{"if":"자체 처리","then":"flat"},"adoption":{"if":"표준화","then":"up"}}',
    ),
  ),
};
const clone = (id: string, day = x.day): Observation => ({ ...x, id, origin: id, digest: hash(id), day });
const key = `${x.id}@${hash(pair.idea.topic).slice(0, 16)}`;
const proof = direct.filter((p) => p.observation === x.id).map((p) => ({ ...p, observation: key }));
const m: Metrics = {
  issuer: "GLW",
  day: x.day,
  ref: x.url,
  price: 0.1,
  mentions: 0.2,
  forecasts: 0.3,
  perShare: true,
  quality: true,
  riskClear: true,
  dilution: true,
  debt: true,
  liquid: true,
  concentration: true,
  runway: 100,
  catalystDays: 60,
};
const sample = (proof: Proof[], metrics: Metrics[] = [m]) =>
  diligenceAt(key, { proof, metrics }, "2026-01-28")[0];
const card = (screen: Screen = empty) => {
  const c = choose([x], tape, () => pair, screen).cards[0];
  assert.ok(c);
  return c;
};
test("customer evidence does not prove a second-tier issuer or ETF", () => {
  const c = card({ proof: direct, metrics: [m] });
  assert.ok(c.upstream[0]?.exposed);
  assert.equal(c.companies.length, 0);
  assert.equal(c.state, "watch");
  assert.equal(c.proxyUse, "unmapped");
  assert.equal(c.grade, "early");
});
test("three times paid volume at 20% of unit price means a decline in spend", () => {
  const f = { axis: "adoption" as const, basis: "previous" as const, baselineAsOf: "2025-01-01" };
  const a = assess(
    {
      ...x,
      facts: [
        { ...f, metric: "단가", unit: "USD/unit", prior: 10, now: 2 },
        { ...f, metric: "유료 작업량", unit: "unit", prior: 1, now: 3 },
      ],
    },
    pair.idea,
  );
  assert.equal(a.spending, 0.6);
  assert.equal(a.spendingDirection, "down");
  assert.equal(a.dimensions[2]?.facts[1]?.observed, "up");
  assert.equal(a.dimensions[2]?.facts[1]?.surprise, "unknown");
});
test("cost savings can be supported without growth or a buyer", () => {
  const scopes = ["cost", "margin", "exposure"] as const;
  const savings = scopes.map((scope, i) => ({
    ...(proof[0] as Proof),
    scope,
    id: String(i),
    path: "savings" as const,
  }));
  assert.ok(sample(savings)?.eligible);
  assert.ok(!sample(savings.slice(1))?.eligible);
});
test("self supply challenges external route only", () => {
  const counter = { ...(proof[0] as Proof), scope: "counter" as const, id: "no" };
  assert.ok(!sample([...proof, counter])?.exposed);
  assert.ok(sample([...proof, { ...counter, path: "savings" }])?.exposed);
});
test("duplicate sources, delayed capacity, and revoked evidence cannot validate supply", () => {
  const refs = proof.map((p) => ({ ...p, direct: false }));
  assert.ok(!sample([...refs, ...refs])?.exposed);
  assert.ok(sample([...refs, ...refs.map((p) => ({ ...p, origin: "buyer", id: `${p.id}2` }))])?.exposed);
  assert.ok(!sample(proof.map((p) => (p.scope === "capacity" ? { ...p, day: "2026-02-01" } : p)))?.exposed);
  const p = proof[0] as Proof;
  assert.ok(!sample([...proof, { ...p, id: "revoke", retracts: p.id }])?.exposed);
});
test("missing, stale, illiquid, short runway and dilution block eligibility", () => {
  assert.ok(sample(proof)?.eligible);
  for (const bad of [
    { forecasts: null },
    { day: "2026-01-01" },
    { liquid: false },
    { dilution: false },
    { perShare: false },
    { quality: false },
    { riskClear: false },
    { runway: 60 },
    { debt: false },
    { concentration: false },
  ])
    assert.ok(!sample(proof, [{ ...m, ...bad }])?.eligible);
  assert.equal(sample(proof, [])?.priced, "unknown");
});
test("delayed adoption cannot be counted as success and does not rewrite growth", () => {
  const c = card();
  const f: Finding = {
    card: c.id,
    day: "2026-02-09",
    axis: "adoption",
    window: "rotation",
    origin: "buyer",
    url: "https://example.org/new",
    metric: "전환",
    finding: "delayed",
  };
  const a = track(c, dates, empty, [], [f]);
  assert.equal(a.checks[0]?.values[2]?.result, "delayed");
  assert.equal(a.checks.at(-1)?.values[2]?.result, "unknown");
  assert.equal(a.checks.filter((v) => v.n === 63).length, 2);
  assert.deepEqual([...new Set(a.checks.map((v) => v.check))], ["부품 수요 감소", "보급 증가"]);
});
test("already leading basket visible but not an early price hit", () => {
  const c = choose([x], tape, () => ({
    ...pair,
    critic: { ...pair.critic, proxy: String(peers[0]), fit: "direct" },
  })).cards[0];
  assert.equal(c?.leading, true);
  assert.equal(c?.state, "watch");
});
test("unchanged guidance, no review, private data and repetitions cannot enter", () => {
  const f = {
    axis: "earnings" as const,
    metric: "순이익",
    unit: "USD",
    basis: "guidance" as const,
    baselineAsOf: "2025-01-01",
    prior: 20,
    now: 20,
  };
  assert.equal(choose([{ ...x, facts: [f] }], tape, () => pair).cards[0]?.state, "priced-in");
  assert.equal(choose([x], tape, () => undefined).log[0]?.why, "missing-review");
  assert.equal(
    choose([{ ...x, rights: "private" }], tape, () => {
      throw Error();
    }).log[0]?.why,
    "private",
  );
  assert.equal(choose([x, { ...x, id: "copy" }], tape, () => pair).cards.length, 1);
  assert.throws(() => observation.parse({ ...x, facts: [{ ...f, baselineAsOf: x.day }] }));
});
test("new catalyst can revive rejected idea without inheriting earlier date", () => {
  const a = choose([x, clone("new", "2026-02-10")], tape, (o) =>
    o === x ? { ...pair, critic: { ...pair.critic, verdict: "reject" } } : pair,
  );
  assert.equal(a.cards[1]?.previous, a.cards[0]?.id);
  assert.equal(a.cards[0]?.state, "reject");
  assert.equal(a.cards[1]?.state, "watch");
  assert.equal(a.cards[1]?.day, "2026-02-11");
});
test("later correction preserves original card and forces new review", () => {
  const a = choose([x, { ...clone("err", "2026-01-30"), supersedes: x.id }], tape, () => pair);
  assert.deepEqual(a.cards[0], card());
  assert.equal(track(card(), dates, empty, a.corrections, []).checks[0]?.values[0]?.result, "recheck");
});
test("delayed company link never backdates initial eligibility", () => {
  const sc = { proof: proof.map((p) => ({ ...p, day: "2026-02-02" })), metrics: [m] };
  const c = card(sc);
  assert.equal(c.grade, "early");
  assert.equal(track(c, dates, sc, [], []).confirmed, "2026-02-02");
});
test("day cap across both windows and stable ties", () => {
  const obs = ["1", "2", "3", "4"].map((id) => clone(id));
  const pick = (x: Observation) => ({ ...pair, idea: { ...pair.idea, topic: x.id } });
  const a = choose(obs, tape, pick);
  assert.equal(a.cards.filter((c) => c.state === "watch").length, 3);
  assert.deepEqual(a, choose(obs.reverse(), tape, pick));
});
test("review does not receive conclusion or raw identifiers", () => {
  const text = prompt(x, pair.idea).text;
  for (const v of [x.day, x.url, String(x.issuer), x.observed, pair.idea.mechanism, pair.idea.invalid])
    assert.ok(!text.includes(v));
  assert.throws(() => neutral({ ...x, rights: "private" }));
});
test("first entry only, final window boundary and pending prices", () => {
  assert.equal(first([true, false, true, true], 5), "temporary");
  assert.equal(first([false, false, false, false, true, true], 5), "hit");
  assert.equal(first(Array(21).fill(false), 21), "miss");
  assert.equal(first([...Array(20).fill(false), true], 21), "pending");
  assert.equal(first([null, true, true], 5), "pending");
});
test("media invites and coverage announcements are not launches", () => {
  for (const title of [
    "NASA, SpaceX Invite Media to Watch Launch",
    "Coverage, Briefing Set for NASA Rocket",
    "NASA to Cover SpaceX Mission",
  ])
    assert.equal(
      product({
        ...x,
        supersedes: undefined,
        source: "nasa",
        title,
        summary: "spacecraft launch",
        instant: null,
      }),
      null,
    );
});
