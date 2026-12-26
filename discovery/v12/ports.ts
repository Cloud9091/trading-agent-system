import { readFileSync } from "node:fs";
import type { z } from "zod";
import { boot, manifest, type Ports, payloads } from "../../specs/investing/contracts.ts";
import { hash } from "../domain.ts";
import { diligenceAt, type Screen } from "../v11/logic.ts";
import { type Fact, judge, routeId } from "./evidence.ts";
import type { Route } from "./research.ts";
import type { critic } from "./review.ts";
export const worker = manifest.parse({
  name: "discovery-g12",
  version: "1.2.0",
  owner: "research",
  requires: ["explore@v1"],
  provides: ["research@v1"],
  tools: ["snapshot", "model"],
  timeoutMs: 90000,
  tokenCap: 12000,
  missing: "observe",
});
export function checkPorts() {
  const modules = manifest
    .array()
    .parse(JSON.parse(readFileSync(new URL("../../specs/investing/modules.json", import.meta.url), "utf8")));
  return boot(
    modules.map((m) => (m.owner === "research" ? worker : m)),
    modules.flatMap((m) => m.provides),
  );
}
export type Review = { answer: z.infer<typeof critic>; input: number; output: number; key: string };
export function reviewPort(receipt: Review, expected: string, asOf: number): Ports["research"] {
  return async (req, ctx) => {
    const failed = (code: "LATE" | "GAP" | "NO_BUDGET" | "INVALID") => ({
      ok: false as const,
      code,
      ref: ctx.trace,
      retryAt: null,
    });
    if (ctx.signal.aborted || Date.now() > ctx.deadlineMs) return failed("LATE");
    if (ctx.snapshot !== expected || ctx.asOf !== asOf || !req.question) return failed("INVALID");
    if (!req.evidence.length) return failed("GAP");
    if (receipt.input + receipt.output > Math.min(req.maxTokens, worker.tokenCap)) return failed("NO_BUDGET");
    const a = receipt.answer;
    const next = [a.rotation, a.growth].map((field, i) => ({
      id: hash([ctx.trace, i]),
      field,
      op: "verified",
      value: true,
      unit: "review",
      source: "research",
      dueMs: asOf + (i === 0 ? 90 : 365) * 86400000,
      whenFalse: "review",
      missing: "review",
    }));
    const value = payloads["research.completed"].parse({
      run: receipt.key,
      snapshot: ctx.snapshot,
      role: "counter",
      claims: [
        { statement: a.weakest, kind: "inference", refs: req.evidence },
        { statement: a.distinguish, kind: "unknown", refs: [] },
      ],
      counter: { statement: a.counter, kind: "inference", refs: req.evidence },
      next,
      inputTokens: receipt.input,
      outputTokens: receipt.output,
    });
    return { ok: true, value };
  };
}
export function candidate(
  key: string,
  symbol: string,
  role: string,
  asOf: string,
  screen: Screen,
  refs: string[],
) {
  const d = diligenceAt(routeId(key), screen, asOf.slice(0, 10)).find((a) => a.issuer === symbol);
  const proofIds = d?.paths.flatMap((p) => p.refs) ?? [];
  return payloads["candidate.reviewed"].parse({
    cycle: key,
    entity: symbol,
    paths: [key],
    route: routeId(key),
    role,
    eligible: false,
    priced: d?.priced ?? "unknown",
    reason: d?.eligible
      ? "별도 위험 심사 대기"
      : d?.exposed
        ? "재무·반영도 심사 미충족"
        : "개별 기업 수혜 연결 미확인",
    refs: [...refs, ...proofIds],
  });
}
export function monitor(
  key: string,
  r: Route,
  source: string,
  rows: Fact[],
  asOf: string,
  live: boolean,
  opened: string,
) {
  const t = Date.parse(asOf),
    issued = Date.parse(opened);
  if (!Number.isFinite(issued) || t < issued) throw Error("future case");
  return (["rotation", "growth"] as const).map((window) => {
    const result = judge(rows, key, window, asOf, live);
    const due = issued + (window === "rotation" ? 90 : 365) * 86400000;
    const edge = payloads["edge.assessed"].parse({
      edge: hash([key, window]),
      from: source,
      to: routeId(key),
      relation: r.lens,
      direction: "positive",
      region: "US",
      validFrom: issued,
      validUntil: null,
      lagSessions: window === "rotation" ? 21 : 63,
      state: result.state,
      refs: [source, ...result.refs],
      counters: rows
        .filter((x) => result.refs.includes(x.id) && x.polarity === "challenges")
        .map((x) => x.id),
      reviewMs: due,
    });
    return {
      window,
      edge,
      check: r[window],
      riskReview: result.riskReview,
      due: t >= due,
      action: result.riskReview ? "review" : t >= due ? "recheck" : "observe",
    };
  });
}
