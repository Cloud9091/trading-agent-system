import { addQuestions } from "./market/expand.mjs";
import { execution } from "./runtime/execution.mjs";
import { attributed } from "./contracts.ts";
import { withRoles } from "./market/policy.mjs";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { findings, incident, prompt, samples } from "./contracts.ts";
import { invoke } from "./runtime/provider.mjs";
import { memo } from "./store.mjs";
export function input(name) {
  return incident.parse(samples.find((x) => x.id === name) ?? JSON.parse(readFileSync(name, "utf8")));
}
export function researchRequest(x, cut, prior, roles = execution.roles, task) {
  const base = prompt(x, cut, prior && addQuestions(prior, task));
  return roles ? { request: withRoles(base), shape: attributed } : { request: base, shape: findings };
}
export async function search(x, cut, online, prior, task) {
  const { request, shape } = researchRequest(x, cut, prior, execution.roles, task);
  const result = await memo(["search", request, z.toJSONSchema(shape)], online, () =>
    invoke(request, shape, { timeout: 170000 }),
  );
  shape.parse(result.answer);
  return result;
}
