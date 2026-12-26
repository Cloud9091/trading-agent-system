import { readFileSync } from "node:fs";
import { z } from "zod";
import { findings, incident, prompt, samples } from "./contracts.ts";
import { invoke } from "./runtime/provider.mjs";
import { memo } from "./store.mjs";
export function input(name) {
  return incident.parse(samples.find((x) => x.id === name) ?? JSON.parse(readFileSync(name, "utf8")));
}
export async function search(x, cut, online, prior) {
  const request = prompt(x, cut, prior);
  const result = await memo(["search", request, z.toJSONSchema(findings)], online, () =>
    invoke(request, findings, { timeout: 170000 }),
  );
  findings.parse(result.answer);
  return result;
}
