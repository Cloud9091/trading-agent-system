import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { hash, peers, source, universe } from "./domain.ts";
import { select } from "./engine.ts";
import { loadTape, seal } from "./market.ts";

process.umask(0o077);
const parent = new URL("../evaluation/g1/", import.meta.url);
const raw = readFileSync(new URL("sources.json", parent), "utf8");
const inputs = z
  .object({ start: z.iso.date(), end: z.iso.date(), gaps: z.array(z.string()), rows: z.array(source) })
  .parse(JSON.parse(raw));
const tape = loadTape();
const market = seal(tape, inputs.end);
const policy = {
  version: "g1.1",
  peers,
  cohort: hash(universe),
  market,
  news: hash(raw),
  rankLookback: 20,
  entry: 5,
  persistence: 2,
  minimum: 10,
  limit: 3,
  cooldown: 6,
  cut: "2026-09-01",
  windows: [5, 21, 42, 63, 126, 252],
  primary: "first entry followed by hold vs all eligible themes same day",
  code: hash(
    ["domain", "engine", "market", "freeze"].map((f) =>
      readFileSync(new URL(`${f}.ts`, import.meta.url), "utf8"),
    ),
  ),
};
const research = select(inputs.rows, Object.fromEntries(market.days.map((d) => [d, tape[d] ?? {}])));
const unique = new Map(research.routes.filter((x) => x.status === "watch").map((x) => [x.event.id, x]));
const audit = [...unique.values()]
  .sort((a, b) => hash(a.event.id).localeCompare(hash(b.event.id)))
  .slice(0, 30);
const frozen = JSON.stringify({ policy, research, gaps: inputs.gaps, audit: audit.map((x) => x.cycle) });
const id = hash(frozen);
const dir = new URL(`${id}/`, parent);
mkdirSync(dir, { recursive: true });
const write = (path: string, data: string) => {
  const url = new URL(path, dir);
  if (!existsSync(url)) writeFileSync(url, data, { flag: "wx" });
  else if (readFileSync(url, "utf8") !== data) throw Error("input mutated");
};
write("watch.json", frozen);
write("sources.json", raw);
write("tape.json", JSON.stringify(Object.fromEntries(market.days.map((d) => [d, tape[d]]))));
write(
  "audit.json",
  JSON.stringify(
    audit.map(({ event, rule, cycle }) => ({
      url: event.url,
      id: event.id,
      title: event.title,
      day: event.day,
      cycle,
      rule: rule.key,
    })),
  ),
);
writeFileSync(new URL("CURRENT", parent), id);
console.log("frozen", id, unique.size, "distinct watch sources", audit.length, "audit cases");
