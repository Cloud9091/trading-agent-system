import { hash } from "../domain.ts";
import { edition } from "./edition.mjs";
import { combine, follow } from "./monitor.ts";
import { entries, read, save } from "./store.ts";

process.umask(0o077);
const { key, item } = edition();
const now = new Date().toISOString();
const memory = combine([...item.memory, ...entries("inbox"), ...entries("facts")]);
const prior = entries("reviews").sort((a, b) => b.at.localeCompare(a.at));
let changed = 0;
const open = new Map(item.rows.map((row) => [row.key, { row, edition: key }]));
for (const last of prior) {
  if (open.has(last.key)) continue;
  if (!/^[a-f0-9]{64}$/.test(last.edition)) throw Error("bad history");
  const older = read(`runs/${last.edition}.json`);
  if (hash(older) !== last.edition) throw Error("missing original");
  const row = older.rows.find((r) => r.key === last.key);
  if (!row) throw Error("missing case");
  open.set(row.key, { row, edition: last.edition });
}
for (const { row, edition: owner } of open.values()) {
  const previous = prior.find((x) => x.key === row.key);
  const opened = previous?.opened ?? now;
  const current = follow(row, memory, now, "live", opened);
  if (previous?.signature === current.signature) continue;
  const record = { ...current, edition: owner, opened, previous: previous ? hash(previous) : null };
  save(`reviews/${hash(record)}.json`, record);
  changed++;
}
console.log({ changed, checked: open.size, mode: "private monitoring; excluded from forward scores" });
