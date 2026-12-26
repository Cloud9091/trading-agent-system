import { hash } from "../domain.ts";
import { type Fact, fact, knowledge } from "./evidence.ts";
import { monitor } from "./ports.ts";
import type { Route } from "./research.ts";

type RecordRow = { key: string; r: Route; source: string; opened: string };
export function follow(
  row: RecordRow,
  memory: Fact[],
  at: string,
  mode: "live" | "replay",
  opened = row.opened,
) {
  const live = mode === "live";
  const product = knowledge(memory, row.r, at, live);
  const timeline = monitor(row.key, row.r, row.source, memory, at, live, opened);
  const references = [
    ...new Set([...product.map((x) => x.id), ...timeline.flatMap((x) => x.edge.refs)]),
  ].sort();
  const signature = hash([row.key, mode, opened, references, timeline]);
  return { key: row.key, at, mode, timeline, references, signature };
}
export function combine(items: unknown[]) {
  const map = new Map<string, Fact>();
  for (const raw of items) {
    const x = fact.parse(raw);
    if (map.has(x.id) && hash(x) !== hash(map.get(x.id))) throw Error("conflicting version");
    map.set(x.id, x);
  }
  return [...map.values()];
}
