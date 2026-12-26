import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { z } from "zod";
import fixtures from "./cases.json" with { type: "json" };
import { boot, type Ports, parseMessage, payloads, states } from "./contracts.ts";
import { checkRecovery } from "./ledger.ts";
import modules from "./modules.json" with { type: "json" };
import {
  affected,
  allowed,
  asOf,
  balance,
  buy,
  discover,
  firstLead,
  grant,
  pathsFrom,
  publish,
  release,
  smallCap,
  transitions,
} from "./policy.ts";

import spec from "./trial.json" with { type: "json" };
import { preregister, trial } from "./trial.ts";

const s = z.string(),
  n = z.int(),
  b = z.boolean();
const strings = z.array(s),
  nums = z.array(n);
function example<T>(id: string, shape: z.ZodType<T>, check: (x: T) => unknown) {
  test(id, () => {
    const c = fixtures.find((x) => x.id === id);
    assert.ok(c);
    assert.deepEqual(check(shape.parse(c.given)), c.expected);
  });
}
example("T01", z.object({ root: s, known: strings, edges: strings.array() }), (x) =>
  discover(x.root, x.known, x.edges),
);
example("T02", z.object({ origin: s, copies: n, correction: n, cutoffs: nums }), (x) => {
  const reports = Array.from({ length: x.copies }, () => ({ origin: x.origin, at: 0, value: "claim" }));
  reports.push({ origin: x.origin, at: x.correction, value: "corrected" });
  return x.cutoffs.map((t) => {
    const visible = new Map(reports.filter((r) => r.at <= t).map((r) => [r.origin, r.value]));
    return [visible.size, visible.get(x.origin)];
  });
});
example("T03", z.object({ paths: z.record(s, strings), broken: s }), (x) => affected(x.paths, x.broken));
example("T04", z.object({ history: z.tuple([s, n, s]).array(), arrivals: strings }), (x) => {
  const cycles = x.history.slice();
  for (const name of x.arrivals)
    cycles.push([
      name,
      1 + Math.max(0, ...cycles.filter((c) => c[0] === name).map((c) => c[1])),
      "discovered",
    ]);
  return cycles;
});
example("T05", z.object({ runway: n, catalyst: n, dilutionVerified: b, liquid: b }), (x) =>
  smallCap(x.runway, x.catalyst, x.dilutionVerified, x.liquid),
);
example("T06", z.object({ rotation: n, growth: n, sell: n, fill: n }), (x) =>
  balance(x.rotation, x.growth, x.sell, x.fill),
);
example("T07", z.object({ approved: n, current: n, filled: n, requested: n }), (x) =>
  buy(x.approved, x.current, x.filled, x.requested),
);
example("T08", z.object({ active: z.record(s, n), corrected: s, target: n }), (x) => {
  delete x.active[x.corrected];
  return Math.min(x.target, ...Object.values(x.active));
});
example("T09", z.object({ observations: z.tuple([b, b, b, b]).array() }), (x) =>
  x.observations.map((row) => release(...row)),
);
example(
  "T10",
  z.object({ modelMs: n, tokens: n, macOnline: b, hostOnline: b, ack: b.array(), delays: nums }),
  (x) => {
    const research = x.macOnline && x.tokens > 0 && x.modelMs <= 90000;
    const gap = !x.hostOnline || !x.macOnline;
    let ackAt: number | null = null,
      attempts = 0;
    if (x.hostOnline)
      for (const delay of x.delays) {
        if (x.ack[attempts++]) {
          ackAt = delay;
          break;
        }
      }
    return { research, gap, sentAt: attempts ? x.delays[0] : null, ackAt, attempts };
  },
);
example("T11", z.object({ qty: n, gapOpen: n, states: strings, split: n }), (x) => ({
  eligiblePrices: x.states.map((state) => (state === "open" ? x.gapOpen : null)),
  splitQty: x.qty * x.split,
  pendingLoss: x.qty > 0 && x.states.includes("delisted"),
}));
example("T12", z.object({ days: b.array().array() }), (x) => x.days.map(firstLead));
example("T13", z.object({ cutoff: n, observations: nums.array() }), (x) =>
  [x.cutoff, Number.MAX_SAFE_INTEGER].map((t) => asOf(x.observations, t)),
);
example("T14", z.object({ original: strings, replacement: strings }), (x) => {
  const registry = new Map<string, string>();
  function register(experiment: string, names: string[]) {
    assert.ok(!registry.has(experiment));
    const declared = names
      .map((name, i) => ({
        ...modules[0],
        name,
        provides: [`role${i}@v1`],
        requires: i ? [`role${i - 1}@v1`] : [],
      }))
      .reverse();
    registry.set(experiment, JSON.stringify(declared));
  }
  function replay(experiment: string) {
    const saved = registry.get(experiment);
    assert.ok(saved);
    return boot(JSON.parse(saved), ["role2@v1"]);
  }
  register("old", x.original);
  const prior = replay("old");
  register("new", x.replacement);
  assert.deepEqual(replay("old"), prior);
  assert.throws(() => register("old", x.replacement));
  return [replay("old"), replay("new")];
});
example(
  "T15",
  z.object({
    previous: z.object({ version: n }),
    requests: z.looseObject({ version: n, rights: s, count: n.optional() }).array(),
  }),
  (x) => {
    let page = x.previous;
    return x.requests.map((r) => {
      page = publish(page, {
        version: r.version,
        rights: r.rights,
        ...(r.count === undefined ? {} : { count: r.count }),
      });
      return page;
    });
  },
);
example("T16", z.object({ decision: n, responses: z.tuple([s, n, b]).array(), winners: strings }), (x) => {
  const all = x.responses.map((r) => r[0]),
    agreed = x.responses.filter(([, at, yes]) => at <= x.decision && yes).map((r) => r[0]);
  return { all, agreed, missed: x.winners.filter((id) => !agreed.includes(id)) };
});
example("T17", z.object({ bucketLimit: n, issuerLimit: n, used: nums, request: n }), (x) =>
  grant(x.issuerLimit, x.bucketLimit, x.used, x.request),
);
example(
  "T18",
  z.object({ epoch: n, execution: s, qty: n, attempts: z.tuple([n, s]).array() }),
  checkRecovery,
);

test("G0 coverage and state graphs", () => {
  const doc = readFileSync(new URL("../../docs/event-investing-architecture.ko.md", import.meta.url), "utf8");
  const expected = Array.from({ length: 18 }, (_, i) => `T${String(i + 1).padStart(2, "0")}`);
  assert.deepEqual(
    fixtures.map((x) => x.id),
    expected,
  );
  assert.deepEqual(
    [...doc.matchAll(/^\| (T\d{2}) \|/gm)].map((m) => m[1]),
    expected,
  );
  for (const k of Object.keys(states) as (keyof typeof states)[]) {
    const nodes = new Set<string>(states[k]);
    assert.deepEqual(new Set(Object.keys(transitions[k])), nodes);
    for (const row of Object.values(transitions[k])) for (const t of row) assert.ok(nodes.has(t));
  }
  assert.equal(allowed("risk", "exit", "resolved"), false);
  assert.equal(allowed("thesis", "expired", "issued"), false);
  assert.equal(allowed("order", "filled", "accepted"), false);
  assert.throws(() => balance(40, 60, 41, 10));
  assert.equal(release(true, false, true, false), false);
  assert.deepEqual(firstLead([false, false, false, false, false, true, true]), ["miss", null, null]);
});
test("Manifest completeness, incompatible provider, owner conflict and dependency cycle", () => {
  const ports: Record<keyof Ports, true> = {
    fetch: true,
    research: true,
    classify: true,
    explore: true,
    publishThesis: true,
    strategy: true,
    risk: true,
    allocate: true,
    simulate: true,
    settle: true,
    notify: true,
    measure: true,
    export: true,
  };
  const required = Object.keys(ports).map((p) => `${p.toLowerCase()}@v1`);
  assert.equal(boot(modules, required).length, required.length);
  assert.throws(() => boot(modules, ["risk@v2"]), /MISSING_PORT/);
  assert.throws(() => boot([...modules, { ...modules[0], name: "other" }], []), /DUPLICATE_OWNER/);
  assert.throws(
    () => boot([{ ...modules[0], requires: ["export@v1"] }, ...modules.slice(1)], []),
    /DEPENDENCY_CYCLE/,
  );
});
test("Reject malformed messages, missing units, future receipt and live execution", () => {
  const msg = {
    id: "f",
    stream: "fills",
    revision: 1,
    schemaVersion: 1,
    idem: "p/1",
    trace: "t",
    parents: ["o"],
    sourceRef: "p",
    rights: "private",
    occurredMs: null,
    publishedMs: null,
    receivedMs: 1,
    availableMs: 1,
    recordedMs: 1,
    kind: "paper.filled",
    payload: {
      order: "o",
      venue: "paper-daily",
      executionId: "1",
      priceEvent: "price",
      qty: 1,
      priceMicro: 10,
      feeMicro: 0,
      epoch: 1,
    },
  };
  assert.equal(Object.keys(payloads).length, 21);
  assert.deepEqual(parseMessage(msg), msg);
  for (const bad of [
    { recordedMs: 0 },
    { parents: ["f"] },
    { rights: "unknown" },
    { schemaVersion: 2 },
    { kind: "bogus" },
    { payload: { ...msg.payload, venue: "live" } },
    { payload: { ...msg.payload, priceMicro: undefined } },
    { payload: { ...msg.payload, qty: -1 } },
    { apiKey: "secret" },
  ])
    assert.throws(() => parseMessage({ ...msg, ...bad }));
});

test("An incomplete registration cannot activate a trial", () => {
  assert.deepEqual(trial.parse(spec), spec);
  assert.throws(() => preregister(spec, 0), /OBSERVE_ONLY/);
  assert.throws(() => preregister({ ...spec, mode: "paper", startMs: 2 }, 1), /OBSERVE_ONLY/);
  const ready = {
    ...spec,
    mode: "paper",
    startMs: 2,
    calendar: "c",
    universe: "u",
    sourcePolicy: "s",
    costPolicy: "f",
    codeHash: "v",
    modelPolicy: "m",
    dataBudgetMicro: 0,
  };
  assert.deepEqual(preregister(ready, 1), ready);
  assert.throws(() => preregister(ready, 2), /OBSERVE_ONLY/);
  assert.throws(() => preregister({ ...ready, capitalBps: [8000, 8000] }, 1));
  assert.throws(() => preregister({ ...ready, mode: "live" }, 1));
});
test("First attempted lead, alternative paths and delayed observations", () => {
  assert.deepEqual(firstLead([true, false, true, true]), ["temporary", 1, null]);
  assert.deepEqual(firstLead([true]), ["pending", 1, null]);
  assert.deepEqual(
    pathsFrom("event", [
      ["event", "a"],
      ["event", "b"],
      ["a", "target"],
      ["b", "target"],
      ["target", "event"],
    ]),
    [
      ["event", "a", "target"],
      ["event", "b", "target"],
    ],
  );
  assert.equal(
    asOf(
      [
        [0, 1, 9, 3],
        [0, 15, 5, 7],
        [12, 1, 1, 8],
      ],
      8,
    ),
    null,
  );
  assert.equal(
    asOf(
      [
        [0, 1, 9, 3],
        [0, 15, 5, 7],
        [12, 1, 1, 8],
      ],
      9,
    ),
    3,
  );
  assert.throws(() => boot([{ ...modules[0], tools: ["model"], tokenCap: 1 }], []), /TOOL_DENIED/);
});
