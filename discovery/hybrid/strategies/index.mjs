import { readFileSync } from "node:fs";
import { resolvePaths } from "../../../dist/config/index.js";
import { boot } from "../../../specs/investing/contracts.ts";
import research from "../memory/research.json" with { type: "json" };
import { swing } from "./swing.mjs";

const registry = { swing };
const routes = ["event", "follower", "revival"];
const role = (name, requires, provides) => ({
  name,
  requires,
  provides,
  version: "1.0.0",
  owner: "strategy",
  tools: ["snapshot"],
  timeoutMs: 5000,
  tokenCap: 0,
  missing: "observe",
});
export function localOptions() {
  try {
    return JSON.parse(readFileSync(resolvePaths().config, "utf8")).discovery ?? {};
  } catch (e) {
    if (e.code === "ENOENT") return {};
    throw e;
  }
}
function freeze(x) {
  if (x && typeof x === "object") {
    Object.freeze(x);
    for (const v of Object.values(x)) if (!Object.isFrozen(v)) freeze(v);
  }
  return x;
}
export function profile(options = {}, plugins = registry) {
  const names = options.strategies ?? [options.profile ?? "swing"];
  const enabled = options.routes ?? routes;
  if (
    !Array.isArray(names) ||
    !names.length ||
    names.some((n) => !Object.hasOwn(plugins, n)) ||
    !Array.isArray(enabled) ||
    enabled.some((r) => !routes.includes(r))
  )
    throw Error("Unknown strategy or route");
  const ports = names.map((n) => "strategy." + n + "@v1");
  const order = boot(
    [
      research,
      ...names.map((n, i) => role(n, ["research@v2"], [ports[i]])),
      role("combine", ports, ["strategy@v1"]),
    ],
    ["strategy@v1"],
  );
  const plan = {
    version: "d2.1",
    name: options.profile ?? names[0],
    names,
    enabled,
    order,
    optional: {
      ...options.optional,
      expertReview: false,
      pairedReview: false,
      paper: false,
      risk: "advisory",
    },
  };
  return {
    plan,
    decide(input) {
      const frozen = freeze(
        structuredClone({ ...input, cases: input.cases.filter((x) => enabled.includes(x.route)) }),
      );
      const arms = {},
        failures = [];
      for (const n of names) {
        try {
          arms[n] = plugins[n](frozen);
        } catch {
          failures.push(n);
        }
      }
      const selected = names.find((n) => arms[n]);
      if (!selected) throw Error("No available strategy");
      return { ...arms[selected], selected, arms, failures };
    },
  };
}
