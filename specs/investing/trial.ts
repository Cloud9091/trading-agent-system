import { z } from "zod";

const id = z.string().trim().min(1);
const pos = z.int().positive(),
  bps = pos.max(10000);
const weights = (length: number, total: number) =>
  z
    .array(bps)
    .length(length)
    .refine((a) => a.reduce((sum, x) => sum + x, 0) === total);
const windows = z.tuple([pos, pos, pos]).refine(([a, b, c]) => a < b && b < c);
export const trial = z
  .strictObject({
    mode: z.enum(["fixture", "paper"]),
    version: id,
    startMs: pos.nullable(),
    calendar: id.nullable(),
    universe: id.nullable(),
    sourcePolicy: id.nullable(),
    costPolicy: id.nullable(),
    codeHash: id.nullable(),
    modelPolicy: id.nullable(),
    dataBudgetMicro: z.int().nonnegative().nullable(),
    currency: z.literal("USD"),
    initialCashMicro: pos,
    capitalBps: weights(2, 10000),
    issuerBps: bps,
    speculativeBps: bps,
    themeBps: bps,
    factorBps: bps,
    probeBps: bps,
    advBps: bps,
    minDollarVolume: pos,
    feeBps: bps,
    impactBps: z.tuple([bps, bps]),
    routing: weights(5, 100),
    researchTokens: pos,
    maxPicksPerHorizon: pos,
    minPeers: pos,
    lookback: pos,
    topBps: bps,
    entryWindow: z.literal(5),
    persistence: z.literal(2),
    rotation: windows,
    growth: windows,
    strategyRules: id,
    riskRules: id,
    primaryArm: z.literal("B"),
    controls: z.tuple([
      z.literal("A"),
      z.literal("C"),
      z.literal("D"),
      z.literal("spy"),
      z.literal("momentum"),
      z.literal("random"),
      z.literal("v2"),
    ]),
    minClusters: pos,
    minShockClusters: pos,
    maxDrawdownBps: bps,
    maxRiskGapMs: pos,
    deliveryTargetMs: pos,
    deliveryTargetBps: bps,
    mainMetric: z.literal("paired_net_return_B_minus_D"),
    inference: z.literal("cluster-p05-v1"),
  })
  .refine((x) => x.speculativeBps <= x.issuerBps && x.minShockClusters <= x.minClusters);
export function preregister(raw: unknown, nowMs: number) {
  const spec = trial.parse(raw);
  if (spec.mode !== "paper" || Object.values(spec).includes(null) || !spec.startMs || spec.startMs <= nowMs)
    throw Error("OBSERVE_ONLY");
  return spec;
}
