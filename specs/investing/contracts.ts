import { z } from "zod";

const id = z.string().trim().min(1).max(256);
const seq = z.int().positive();
const time = z.int().nonnegative();
const bps = time.max(10000);
const ids = z.array(id);
const evidence = ids.min(1);
const obj = z.strictObject;
const horizon = z.enum(["rotation", "growth"]);
const scope = obj({
  type: z.enum(["market", "cycle", "edge", "issuer", "instrument", "factor", "source"]),
  id,
});
export const states = {
  cycle: ["discovered", "testing", "spreading", "saturated", "dormant"],
  edge: ["inferred", "supported", "challenged", "conflict", "stale"],
  thesis: ["draft", "watch", "issued", "stronger", "weaker", "rejected", "expired"],
  priced: ["unknown", "low", "spreading", "crowded"],
  position: ["flat", "trial", "expanded", "reduced", "closed"],
  risk: ["suspect", "restricted", "reduce", "exit", "stabilizing", "trial", "corrected", "resolved"],
  order: ["proposed", "reserved", "accepted", "partial", "filled", "cancelled", "expired", "rejected"],
} as const;
export const condition = obj({
  id,
  field: id,
  op: z.enum(["lt", "lte", "eq", "gte", "gt", "verified"]),
  value: z.union([z.number(), z.boolean(), id]),
  unit: id,
  source: id,
  dueMs: time,
  whenFalse: z.enum(["review", "reduce", "reject"]),
  missing: z.enum(["pause", "review"]),
});
const claim = obj({ statement: id, kind: z.enum(["fact", "inference", "unknown"]), refs: ids }).refine(
  (x) => x.kind === "unknown" || x.refs.length > 0,
);
const edge = obj({
  edge: id,
  from: id,
  to: id,
  relation: id,
  direction: z.enum(["positive", "negative", "neutral"]),
  region: id,
  validFrom: time,
  validUntil: time.nullable(),
  lagSessions: time,
  state: z.enum(states.edge),
  refs: evidence,
  counters: ids,
  reviewMs: time,
}).refine((x) => x.from !== x.to && (x.validUntil === null || x.validUntil > x.validFrom));
const decision = obj({
  account: id,
  snapshot: id,
  experiment: id,
  policy: id,
  modelRuns: ids,
  asOf: time,
  accountRev: time,
  riskRev: time,
  epoch: seq,
  version: id,
  instrument: id,
  targetBps: bps.nullable(),
  expiresMs: time,
  reason: id,
}).refine((x) => x.expiresMs > x.asOf);
const common = obj({
  id,
  stream: id,
  revision: seq,
  schemaVersion: z.literal(1),
  idem: id,
  trace: id,
  parents: ids,
  sourceRef: id,
  rights: z.enum(["private", "aggregate", "public"]),
  occurredMs: time.nullable(),
  publishedMs: time.nullable(),
  receivedMs: time,
  availableMs: time,
  recordedMs: time,
});
export const payloads = {
  "source.observed": obj({
    source: id,
    externalId: id,
    sourceRev: id,
    origin: id,
    precision: z.enum(["instant", "day", "unknown"]),
    useFor: z.enum(["alert", "research"]),
    supersedes: id.nullable(),
    contentRef: id,
  }),
  "listing.changed": obj({
    instrument: id,
    issuer: id,
    ticker: id,
    venue: id,
    validFrom: time,
    validUntil: time.nullable(),
  }).refine((x) => x.validUntil === null || x.validUntil > x.validFrom),
  "market.sample": obj({
    instrument: id,
    asOf: time,
    basis: z.enum(["raw", "adjusted"]),
    priceMicro: seq,
    field: z.enum(["open", "close", "bid", "ask", "trade"]),
    volume: time.nullable(),
    size: time.nullable(),
    state: z.enum(["open", "closed", "halted", "delisted"]),
  }),
  "market.action": obj({
    instrument: id,
    actionKey: id,
    effectiveMs: time,
    action: z.discriminatedUnion("kind", [
      obj({ kind: z.literal("split"), num: seq, den: seq }),
      obj({ kind: z.literal("dividend"), perShareMicro: time }),
      obj({ kind: z.literal("rename"), ticker: id }),
      obj({ kind: z.literal("delist"), recoveryMicro: time.nullable() }),
    ]),
  }),
  "incident.grouped": obj({
    incident: id,
    refs: evidence,
    route: z.enum(["new", "spread", "neglected", "reverse", "recheck"]),
    cycles: ids,
  }),
  "cycle.changed": obj({
    narrative: id,
    cycle: id,
    previous: id.nullable(),
    incidents: evidence,
    state: z.enum(states.cycle),
    reason: id,
  }),
  "edge.assessed": edge,
  "research.completed": obj({
    run: id,
    snapshot: id,
    role: id,
    claims: z.array(claim).min(1),
    counter: claim,
    next: z.array(condition),
    inputTokens: time,
    outputTokens: time,
  }),
  "candidate.reviewed": obj({
    cycle: id,
    entity: id,
    paths: evidence,
    route: id,
    priced: z.enum(states.priced),
    role: id,
    eligible: z.boolean(),
    reason: id,
    refs: evidence,
  }).refine((x) => !x.eligible || x.priced !== "unknown"),
  "thesis.changed": obj({
    thesis: id,
    cycle: id,
    state: z.enum(states.thesis),
    goal: id,
    horizon,
    basket: evidence,
    cohort: id,
    snapshot: id,
    paths: evidence,
    claims: z.array(claim).min(1),
    counter: claim,
    confirm: condition,
    invalidate: condition,
    reenter: condition,
    expiresMs: time,
    reviewer: id,
    firstVisibleMs: time.nullable(),
  }).refine(
    (t) =>
      !["issued", "stronger", "weaker"].includes(t.state) ||
      (t.firstVisibleMs !== null && t.expiresMs > t.firstVisibleMs),
  ),
  "condition.checked": obj({
    condition: id,
    result: z.enum(["met", "unmet", "missing", "delayed"]),
    refs: ids,
    nextMs: time.nullable(),
  }),
  "risk.changed": obj({
    risk: id,
    scope,
    state: z.enum(states.risk),
    limitBps: bps.nullable(),
    reason: id,
    refs: evidence,
    nextMs: time,
    release: condition,
  }).refine((x) => (x.state === "exit" ? x.limitBps === 0 : x.state !== "reduce" || x.limitBps !== null)),
  "health.changed": obj({
    scope,
    status: z.enum(["ok", "stale", "gap", "clock", "offline"]),
    sinceMs: time,
    reason: id,
  }),
  "alert.delivery": obj({
    riskEvent: id,
    channel: id,
    status: z.enum(["pending", "sent", "ack", "unknown", "dead"]),
    attempt: time,
  }),
  "decision.proposed": decision,
  "order.changed": obj({
    account: id,
    order: id,
    decisions: evidence,
    instrument: id,
    side: z.enum(["buy", "sell"]),
    state: z.enum(states.order),
    qty: seq,
    filled: time,
    acceptedMs: time.nullable(),
    accountRev: time,
    riskRev: time,
    epoch: seq,
    expiresMs: time,
  }).refine((o) =>
    o.state === "filled"
      ? o.filled === o.qty
      : o.state === "partial"
        ? o.filled > 0 && o.filled < o.qty
        : ["expired", "cancelled"].includes(o.state)
          ? o.filled < o.qty
          : o.filled === 0,
  ),
  "paper.filled": obj({
    order: id,
    venue: z.enum(["paper-daily", "paper-quotes"]),
    executionId: id,
    priceEvent: id,
    qty: seq,
    priceMicro: seq,
    feeMicro: time,
    epoch: seq,
  }),
  "ledger.posted": obj({
    account: id,
    instrument: id.nullable(),
    thesis: id.nullable(),
    cashDeltaMicro: z.int(),
    qtyDelta: z.int(),
    state: z.enum(states.position),
    cause: id,
  }),
  "user.responded": obj({ version: id, response: z.enum(["agree", "disagree", "learned", "abstain"]) }),
  "outcome.measured": obj({
    experiment: id,
    subject: id,
    metric: id,
    window: id,
    value: z.number().nullable(),
    unit: id,
    numerator: time.nullable(),
    denominator: time.nullable(),
    reason: id.nullable(),
  }).refine((r) => r.value !== null || r.reason !== null),
  "report.published": obj({ channel: z.enum(["private", "public"]), snapshot: id, digest: id, version: seq }),
} as const;
export type Kind = keyof typeof payloads;
export type Message<K extends Kind = Kind> = {
  [P in K]: z.infer<typeof common> & { kind: P; payload: z.infer<(typeof payloads)[P]> };
}[K];
export function parseMessage(raw: unknown): Message {
  const { kind, payload, ...meta } = common
    .extend({ kind: z.enum(Object.keys(payloads) as [Kind, ...Kind[]]), payload: z.unknown() })
    .parse(raw);
  if (
    meta.recordedMs < meta.receivedMs ||
    meta.availableMs < Math.max(meta.receivedMs, meta.publishedMs ?? 0)
  )
    throw Error("BAD_CLOCK");
  if (meta.parents.includes(meta.id)) throw Error("SELF_PARENT");
  return { ...meta, kind, payload: payloads[kind].parse(payload) } as Message;
}

export const manifest = obj({
  name: id,
  version: id,
  owner: id,
  requires: ids,
  provides: evidence,
  tools: z.array(z.enum(["snapshot", "model", "source", "channel", "aggregate", "publicSearch"])),
  timeoutMs: seq,
  tokenCap: time,
  missing: z.enum(["pause", "observe", "reject"]),
});
export type Manifest = z.infer<typeof manifest>;
export function boot(raw: unknown[], required: string[]) {
  const modules = raw.map((m) => manifest.parse(m));
  const owners = new Map<string, string>();
  if (new Set(modules.map((x) => x.name)).size !== modules.length) throw Error("DUPLICATE_MODULE");
  for (const m of modules) {
    if (m.tools.includes("model") && (m.owner !== "research" || !m.tokenCap)) throw Error("TOOL_DENIED");
    if (
      m.tools.includes("publicSearch") &&
      (m.owner !== "research" || !m.provides.includes("research@v2") || !m.tools.includes("model"))
    )
      throw Error("TOOL_DENIED");
    for (const key of m.provides) {
      if (!/^[a-z][a-z0-9.-]+@v[1-9][0-9]*$/.test(key)) throw Error("BAD_VERSION");
      if (owners.has(key)) throw Error("DUPLICATE_OWNER");
      owners.set(key, m.name);
    }
  }
  for (const k of [...required, ...modules.flatMap((m) => m.requires)])
    if (!owners.has(k)) throw Error(`MISSING_PORT ${k}`);
  const done = new Set<string>(),
    ordered: string[] = [];
  while (ordered.length < modules.length) {
    const next = modules.find((m) => !ordered.includes(m.name) && m.requires.every((k) => done.has(k)));
    if (!next) throw Error("DEPENDENCY_CYCLE");
    ordered.push(next.name);
    for (const p of next.provides) done.add(p);
  }
  return ordered;
}
export const errors = [
  "INVALID",
  "LATE",
  "GAP",
  "STALE",
  "NO_RIGHTS",
  "NO_BUDGET",
  "UNAVAILABLE",
  "CONFLICT",
  "OLD_EPOCH",
  "RISK_BLOCK",
  "NO_PRICE",
  "LIMIT",
  "UNKNOWN_DELIVERY",
] as const;
export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; code: (typeof errors)[number]; retryAt: number | null; ref: string };
type Context = { trace: string; asOf: number; snapshot: string; deadlineMs: number; signal: AbortSignal };
type Port<I, O> = (request: Readonly<I>, ctx: Readonly<Context>) => Promise<Result<O>>;
type Body<K extends Kind> = Message<K>["payload"];
export interface Ports {
  fetch: Port<
    { cursor: string | null; untilMs: number; policy: string },
    {
      events: Message<"source.observed" | "market.sample" | "market.action" | "listing.changed">[];
      cursor: string;
      gaps: number[][];
    }
  >;
  research: Port<{ evidence: string[]; question: string; maxTokens: number }, Body<"research.completed">>;
  classify: Port<{ observations: string[] }, Body<"incident.grouped">[]>;
  explore: Port<
    { incident: string; maxDepth: number },
    Body<"edge.assessed" | "candidate.reviewed" | "cycle.changed">[]
  >;
  publishThesis: Port<{ research: string[]; counterRun: string }, Body<"thesis.changed">>;
  strategy: Port<
    { theses: string[]; account: string; accountRev: number; policy: string },
    Body<"decision.proposed">[]
  >;
  risk: Port<{ observations: string[]; watch: string[]; exposures: string[] }, Body<"risk.changed">[]>;
  allocate: Port<{ decisionIds: string[]; riskRev: number; epoch: number }, Body<"order.changed">[]>;
  simulate: Port<
    { order: string; marketEvent: string; epoch: number },
    Body<"paper.filled" | "order.changed">
  >;
  settle: Port<{ fill: string; accountRev: number; epoch: number }, Body<"ledger.posted">[]>;
  notify: Port<{ riskEvent: string; channel: string }, Body<"alert.delivery">>;
  measure: Port<{ experiment: string; window: string }, Body<"outcome.measured">[]>;
  export: Port<{ projection: string; channel: "private" | "public" }, Body<"report.published">>;
}
