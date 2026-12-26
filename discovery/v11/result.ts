import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { hash, peers } from "../domain.ts";
import { seal, type Tape } from "../market.ts";
import { track } from "./followup.ts";
import { load, root } from "./io.ts";
import { choose, type Resolve } from "./logic.ts";
import { codeDigest, type Plan, resolver } from "./manifest.ts";
import { measure } from "./measure.ts";
import { observation } from "./types.ts";

export function readRun() {
  const id = readFileSync(new URL("CURRENT", root), "utf8").trim();
  if (!/^[a-f0-9]{64}$/.test(id)) throw Error("invalid id");
  const plan = load(`plans/${id}.json`) as Plan & { sourceRun: string };
  assert.equal(hash(plan), id);
  assert.equal(plan.policy.code, codeDigest(), "re-freeze updated engine before evaluating");
  const tape = load(`runs/${id}/tape.json`) as Tape;
  assert.deepEqual(seal(tape, plan.policy.market.through), plan.policy.market);
  assert.ok(Object.keys(tape).every((d) => d <= plan.policy.market.through));
  assert.deepEqual(plan.policy.peers, peers);
  const { resolve } = resolver(plan.policy.model);
  const keys = new Map(plan.keys);
  for (const [key, r] of keys) {
    assert.match(key, /^[a-f0-9]{64}$/);
    assert.equal(hash(load(`models/${key}.json`)), r.digest);
  }
  const lookup: Resolve = (x) => {
    const answer = resolve(x);
    return answer?.keys.every((k) => keys.has(k)) ? answer : undefined;
  };
  const obs = observation.array().parse(plan.obs);
  assert.deepEqual(choose(obs, tape, lookup, plan.screen), plan.research);
  const dates = new Set(plan.research.cards.map((c) => c.day));
  for (const d of dates) {
    const prefix = Object.fromEntries(Object.entries(tape).filter(([day]) => day <= d));
    const { cards } = choose(
      obs.filter((o) => o.day < d),
      prefix,
      lookup,
      {
        proof: plan.screen.proof.filter((p) => p.day <= d),
        metrics: plan.screen.metrics.filter((m) => m.day <= d),
      },
    );
    assert.deepEqual(
      cards,
      plan.research.cards.filter((c) => c.day <= d),
    );
    assert.ok(cards.filter((c) => c.day === d && c.state === "watch").length <= 3);
  }
  const results = measure(plan, tape);
  const follow = plan.research.cards
    .filter((c) => c.state === "watch")
    .map((c) => track(c, plan.policy.market.days, plan.screen, plan.research.corrections, plan.findings));
  const audit = {
    dates: dates.size,
    records: keys.size,
    tokens: plan.keys.reduce((n, [, r]) => n + r.tokens, 0),
    feeds: Object.fromEntries(
      ["SEC", "product", "G17", "external"].map((f) => [f, obs.filter((x) => x.feed === f).length]),
    ),
  };
  return { id, plan, results, follow, audit };
}
export type Run = ReturnType<typeof readRun>;
