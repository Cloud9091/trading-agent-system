import { z } from "zod";
import type { Card } from "../v11/logic.ts";
import { queue } from "./research.ts";
export const config = z.strictObject({
  since: z.iso.date().nullable(),
  events: z.int().min(1).max(30),
  depth: z.int().min(1).max(12),
  alternatives: z.boolean(),
  extra: z.int().min(0).max(3),
});
export function settings(argv: string[]) {
  const get = (key: string) => argv.find((s) => s.startsWith(`--${key}=`))?.split("=")[1];
  return config.parse({
    since: get("since") ?? null,
    events: Number(get("events") ?? 12),
    depth: Number(get("depth") ?? 8),
    alternatives: !argv.includes("--basic"),
    extra: Number(get("extra") ?? (argv.includes("--basic") ? 0 : 2)),
  });
}
export function intake(cards: Card[], argv = process.argv) {
  const { since, events } = settings(argv);
  const result = queue(
    cards.filter((c) => !since || c.day >= since),
    events,
  );
  if (!result.length) throw Error("no observations in selected period");
  return result;
}
