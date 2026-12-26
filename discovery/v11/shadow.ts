// Manual private forward observation. Never infer an actual publication time from a historical release.
import { existsSync } from "node:fs";
import { hash } from "../domain.ts";
import { select } from "../engine.ts";
import { seal, type Tape } from "../market.ts";
import { files, load, put, root } from "./io.ts";
import type { Card } from "./logic.ts";
import { measure } from "./measure.ts";
import { readRun } from "./result.ts";

process.umask(0o077);
const run = readRun();
const p = run.plan;
const today = new Date();
const ny = { timeZone: "America/New_York" };
const day = today.toLocaleDateString("sv-SE", ny);
const protocol = hash([p.policy.code, p.policy.model, p.policy.peers, p.policy.windows, p.policy.daily]);
const dir = `shadow/${protocol}`;
const reg = `${dir}/registration.json`;
if (!existsSync(new URL(reg, root))) {
  if (!process.argv.includes("--register")) throw Error("First register the new protocol");
  put(reg, {
    start: today.toISOString(),
    day,
    protocol,
    excluded: p.obs.map((x) => x.origin),
    replay: run.id,
    minIndependent: 30,
  });
}
const start = load(reg) as { start: string; day: string; protocol: string; excluded: string[] };
if (start.protocol !== protocol) throw Error("wrong registration");
console.log({ start: start.start, excluded: start.excluded.length, protocol });
type Selection = { id: string; target: string; day: string };
type Entry = {
  run: string;
  at: string;
  day: string;
  cards: Card[];
  origins: string[];
  subset: Selection[];
  expanded: Selection[];
};
const entries = files(`${dir}/entries`).map((f) => load(`${dir}/entries/${f}`) as Entry);
const tape = load(`runs/${run.id}/tape.json`) as Tape;
for (const entry of entries) {
  const old = load(`plans/${entry.run}.json`) as typeof p;
  if (hash(old) !== entry.run || seal(tape, entry.day).hash !== old.policy.market.hash)
    throw Error("historical tape changed");
}
if (process.argv.includes("--record")) {
  if (
    day <= start.day ||
    day !== p.policy.market.through ||
    p.policy.market.days.at(-1) !== day ||
    Number(today.toLocaleString("en-US", { ...ny, hour: "numeric", hourCycle: "h23" })) < 17
  )
    throw Error("requires a new session with closing data after 17:00 NY");
  if (entries.some((x) => x.day === day)) throw Error("session sealed");
  const prior = new Set([...start.excluded, ...entries.flatMap((r) => r.origins)]);
  const ids = p.obs.filter(
    (x) =>
      !prior.has(x.origin) &&
      x.day >= start.day &&
      x.day < day &&
      Date.parse(x.observed) > Date.parse(start.start) &&
      Date.parse(x.observed) <= +today,
  );
  const allowed = new Set(ids.map((x) => x.id));
  const cards = p.research.cards.filter((c) => c.day === day && allowed.has(c.x.id));
  const rules = (key: "subset" | "expanded") =>
    select(p.controls[key], tape)
      .routes.filter((r) => r.day === day && allowed.has(r.event.id) && r.status === "watch")
      .map((r) => ({ id: r.cycle, target: r.rule.target, day }));
  const entry = {
    day,
    run: run.id,
    at: today.toISOString(),
    origins: ids.map((x) => x.origin),
    cards,
    subset: rules("subset"),
    expanded: rules("expanded"),
  };
  put(`${dir}/entries/${day}.json`, entry);
  entries.push(entry);
}
const first = entries[0];
if (first) {
  const data = {
    ...p,
    policy: { ...p.policy, baseline: { ...p.policy.baseline, start: first.day } },
    research: { ...p.research, cards: entries.flatMap((x) => x.cards) },
  };
  const summary = measure(data, tape, {
    subset: entries.flatMap((x) => x.subset),
    expanded: entries.flatMap((x) => x.expanded),
  });
  const sessions = new Set(entries.map((x) => x.day));
  const gaps = summary.dailyLog.filter((x) => !sessions.has(x.day)).map((x) => x.day);
  put(`${dir}/results/${hash([run.id, entries])}.json`, { run: run.id, gaps, summary });
  console.log({ sessions: entries.length, gaps: gaps.length, primary: summary.primary.month });
}
