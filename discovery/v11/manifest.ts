import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";
import { hash, peers, type Source, source } from "../domain.ts";
import { seal, type Tape } from "../market.ts";
import { direct } from "./examples.ts";
import { finding } from "./followup.ts";
import { gather } from "./inputs.ts";
import { load, root } from "./io.ts";
import { choose, diligence, evidence, type Screen } from "./logic.ts";
import {
  critique,
  hypothesis,
  type Observation,
  type Pair,
  requestId,
  scenarioId,
  scenarios,
} from "./types.ts";

const stamp = z.object({
  key: z.string(),
  role: z.string(),
  model: z.string(),
  answer: z.unknown(),
  created: z.number(),
  usage: z.object({ inputTokens: z.int(), outputTokens: z.int() }),
});
export function resolver(model: string) {
  const seen = new Map<string, { digest: string; tokens: number; at: number }>();
  function read(key: string, role: string) {
    const f = `models/${key}.json`;
    if (!existsSync(new URL(f, root))) return;
    const raw = load(f),
      r = stamp.parse(raw);
    if (r.model !== model || r.key !== key || r.role !== role) throw Error("wrong model record");
    seen.set(key, { digest: hash(raw), tokens: r.usage.inputTokens + r.usage.outputTokens, at: r.created });
    return r.answer;
  }
  function resolve(x: Observation): Pair | undefined {
    const a = requestId(model, x);
    const draft = read(a, "hypothesis");
    if (!draft) return;
    const idea = hypothesis.parse(draft);
    const b = requestId(model, x, idea),
      c = scenarioId(model, x, idea);
    const review = read(b, "critique"),
      conditional = read(c, "scenario");
    if (!review || !conditional) return;
    return {
      idea,
      critic: critique.parse(review),
      conditions: scenarios.parse(conditional),
      keys: [a, b, c],
    };
  }
  return { seen, resolve };
}
export function prepare(
  model: string,
  tape: Tape,
  baseline: {
    start: string | undefined;
    end: string;
    hits: number;
    count: number;
    opportunities: number;
    digest: string;
  },
) {
  const { old, obs, gaps } = gather();
  if (new Set(obs.map((x) => x.id)).size !== obs.length) throw Error("duplicate observation");
  const entry = existsSync(new URL("proofs.json", root))
    ? z.strictObject({ proof: evidence.array(), metrics: diligence.array() }).parse(load("proofs.json"))
    : { proof: [], metrics: [] };
  const screen: Screen = { proof: [...direct, ...entry.proof], metrics: entry.metrics };
  const { seen, resolve } = resolver(model);
  const research = choose(obs, tape, resolve, screen);
  const findings = existsSync(new URL("findings.json", root))
    ? finding.array().parse(load("findings.json"))
    : [];
  if (
    findings.some((f) => !research.cards.some((c) => c.id === f.card && c.state === "watch" && c.day < f.day))
  )
    throw Error("invalid outcome reference");
  if (new Set(screen.proof.map((p) => p.id)).size !== screen.proof.length) throw Error("duplicate proof id");
  const subset = old.filter((r) => obs.some((x) => x.feed === "product" && x.id === r.id));
  const mapped = obs
    .filter((x) => x.rights === "derived" && !x.supersedes && !subset.some((r) => r.id === x.id))
    .map((x) =>
      source.parse({
        id: x.id,
        origin: x.origin,
        day: x.day,
        url: x.url,
        title: x.group,
        summary: x.tags.join(" "),
        instant: null,
        source: x.feed === "SEC" ? "sec" : x.feed === "G17" ? "fed" : "ir",
        observed: x.observed,
        digest: x.digest,
      }),
    );
  const controls: { subset: Source[]; expanded: Source[] } = { subset, expanded: [...subset, ...mapped] };
  const keys = [...seen.entries()];
  const day = Object.keys(tape).sort().at(-1);
  if (!day) throw Error("no tape");
  const policy = {
    version: "G1.1",
    baseline,
    model,
    peers,
    market: seal(tape, day),
    short: 5,
    rotation: 21,
    growth: 252,
    windows: [5, 21, 42, 63, 126, 252],
    daily: 3,
    primary: "consider and direct only; weaker proxies diagnostic",
    maxBudget: 120000,
    code: codeDigest(),
  };
  return { policy, controls, obs, gaps, research, screen, keys, findings };
}
export type Plan = ReturnType<typeof prepare>;

export function codeDigest() {
  return hash(
    [
      "manifest.ts",
      "result.ts",
      "collect.mjs",
      "production.py",
      "freeze.mjs",
      "types.ts",
      "logic.ts",
      "inputs.ts",
      "examples.ts",
      "research.mjs",
      "measure.ts",
      "shadow.ts",
      "followup.ts",
      "../market.ts",
      "../domain.ts",
      "../engine.ts",
      "../evaluate.ts",
    ].map((file) => readFileSync(new URL(file, import.meta.url), "utf8")),
  );
}
