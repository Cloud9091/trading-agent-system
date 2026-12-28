import { readFileSync } from "node:fs";
import { z } from "zod";
import { attributed, findings, incident, prompt, samples } from "./contracts.ts";
import { addQuestions } from "./market/expand.mjs";
import { evidenceRules, withRoles } from "./market/policy.mjs";
import { execution } from "./runtime/execution.mjs";
import { invoke } from "./runtime/provider.mjs";
import { memo } from "./store.mjs";
export function input(name) {
  return incident.parse(samples.find((x) => x.id === name) ?? JSON.parse(readFileSync(name, "utf8")));
}
export function researchRequest(x, cut, prior, roles = execution.roles, task, sources = []) {
  const base = prompt(x, cut, prior && addQuestions(prior, task), roles ? sources : undefined);
  return roles
    ? { request: [withRoles(base), evidenceRules].join("\n"), shape: attributed }
    : { request: base, shape: findings };
}
export async function search(x, cut, online, prior, task, sources) {
  const { request, shape } = researchRequest(x, cut, prior, execution.roles, task, sources);
  const result = await memo(["search", request, z.toJSONSchema(shape)], online, () =>
    invoke(request, shape, { timeout: 170000 }),
  );
  shape.parse(result.answer);
  return result;
}
