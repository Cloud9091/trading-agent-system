// Executable G0 reference policies for deterministic fixtures only.
export const transitions = {
  cycle: {
    discovered: ["testing", "dormant"],
    testing: ["spreading", "saturated", "dormant"],
    spreading: ["testing", "saturated", "dormant"],
    saturated: ["spreading", "testing", "dormant"],
    dormant: [],
  },
  thesis: {
    draft: ["watch", "rejected"],
    watch: ["issued", "rejected", "expired"],
    issued: ["stronger", "weaker", "rejected", "expired"],
    stronger: ["weaker", "rejected", "expired"],
    weaker: ["stronger", "rejected", "expired"],
    expired: [],
    rejected: [],
  },
  order: {
    proposed: ["reserved", "rejected", "expired"],
    reserved: ["accepted", "cancelled", "expired", "rejected"],
    accepted: ["partial", "filled", "expired", "cancelled"],
    partial: ["partial", "filled", "cancelled", "expired"],
    filled: [],
    cancelled: [],
    expired: [],
    rejected: [],
  },
  risk: {
    suspect: ["restricted", "reduce", "exit", "corrected", "resolved"],
    restricted: ["reduce", "exit", "stabilizing", "corrected"],
    reduce: ["restricted", "exit", "stabilizing", "corrected"],
    exit: ["stabilizing", "corrected"],
    stabilizing: ["trial", "restricted", "reduce", "exit", "corrected"],
    trial: ["resolved", "restricted", "reduce", "exit", "corrected"],
    resolved: [],
    corrected: [],
  },
  edge: {
    inferred: ["supported", "challenged", "conflict", "stale"],
    supported: ["challenged", "conflict", "stale"],
    challenged: ["supported", "conflict", "stale"],
    conflict: ["challenged", "supported", "stale"],
    stale: ["inferred", "supported", "challenged", "conflict"],
  },
  position: {
    flat: ["trial"],
    trial: ["expanded", "reduced", "closed"],
    expanded: ["reduced", "closed"],
    reduced: ["expanded", "closed"],
    closed: [],
  },
  priced: {
    unknown: ["low", "spreading", "crowded"],
    low: ["unknown", "spreading", "crowded"],
    spreading: ["unknown", "low", "crowded"],
    crowded: ["unknown", "low", "spreading"],
  },
} satisfies Record<string, Record<string, string[]>>;
export function allowed(machine: keyof typeof transitions, from: string, to: string) {
  const edges: Record<string, string[]> = transitions[machine];
  return Object.hasOwn(edges, from) && edges[from]?.includes(to) === true;
}
export function pathsFrom(root: string, edges: string[][]) {
  const result: string[][] = [];
  let layer = [[root]];
  for (let depth = 1; depth <= 3; depth++) {
    const next: string[][] = [];
    for (const path of layer)
      for (const [a, b] of edges) {
        if (!b || a !== path.at(-1) || path.includes(b)) continue;
        const step = [...path, b];
        next.push(step);
        if (depth >= 2) result.push(step);
      }
    layer = next;
  }
  return result;
}
export function discover(root: string, known: string[], edges: string[][]) {
  const candidates = [...new Set(pathsFrom(root, edges).map((path) => path.at(-1)))];
  return { newTopic: !known.includes(root), candidates };
}
export function affected(paths: Record<string, string[]>, edge: string) {
  return Object.keys(paths).filter((x) => paths[x]?.includes(edge));
}
export function smallCap(runway: number, catalyst: number, dilutionVerified: boolean, liquid: boolean) {
  return { retain: true, eligible: runway > catalyst && dilutionVerified && liquid };
}
export function balance(rotation: number, growth: number, sell: number, fill: number) {
  if (
    ![rotation, growth, sell, fill].every((x) => Number.isSafeInteger(x) && x >= 0) ||
    fill > sell ||
    sell > rotation
  )
    throw Error("inventory");
  const total = rotation + growth - fill,
    pending = sell - fill;
  return {
    rotation: rotation - fill,
    growth,
    total,
    pending,
    newSell: Math.max(0, total - growth - pending),
  };
}
export function buy(approved: number, current: number, filled: number, requested: number) {
  if (filled < 0 || requested < filled) throw Error("quantity");
  return { additional: approved === current ? requested - filled : 0, exposed: filled };
}
export function release(cleared: boolean, alternative: boolean, stable: boolean, unblocked: boolean) {
  return (cleared || alternative) && stable && unblocked;
}
export function firstLead(days: boolean[]) {
  const k = days.slice(0, 5).indexOf(true);
  if (k < 0) return [days.length < 5 ? "pending" : "miss", null, null];
  if (days.length === k + 1) return ["pending", k + 1, null];
  return days[k + 1] ? ["confirmed", k + 1, k + 2] : ["temporary", k + 1, null];
}
export function grant(issuerRemaining: number, bucketLimit: number, used: number[], request: number) {
  const granted = Math.max(
    0,
    Math.min(issuerRemaining, bucketLimit - used.reduce((s, x) => s + x, 0), request),
  );
  return { granted, blocked: request - granted };
}
export function asOf(observations: number[][], t: number) {
  return (
    observations
      .filter(
        ([effective, available, recorded]) =>
          Math.max(effective ?? Infinity, available ?? Infinity, recorded ?? Infinity) <= t,
      )
      .sort((a, b) => (b[2] ?? 0) - (a[2] ?? 0))[0]?.[3] ?? null
  );
}
export function publish(
  previous: { version: number; count?: number },
  next: { version: number; rights: string; count?: number },
) {
  if (
    next.rights !== "public" ||
    next.version <= previous.version ||
    next.count === undefined ||
    !Number.isSafeInteger(next.count) ||
    next.count < 0
  )
    return previous;
  return { version: next.version, count: next.count };
}
