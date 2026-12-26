import { batch } from "./batch.mjs";
import { extra, searchClues } from "./evidence.ts";
import { dataSource } from "./source.mjs";

process.umask(0o077);
const { end, selected, config } = await batch();
const online = process.argv.includes("--online");
const data = dataSource(config.tauricKey, online);
const jobs = new Map();
for (const { r } of selected) {
  for (const q of [r.query, r.counterQuery])
    jobs.set(`news ${q}`, async () => {
      const page = await data.news(q, end);
      return [page?.length, page?.filter((a) => Date.parse(a.available) <= Date.parse(end)).length];
    });
  for (const { symbol } of r.firms.slice(0, 2))
    jobs.set(symbol, async () => {
      const f = await data.filing(symbol, end);
      const p = await data.financial(symbol, end);
      return [f?.content.length, p?.length];
    });
}
const tasks = [...jobs];
async function worker() {
  while (tasks.length && data.gaps.length < 12) {
    const [key, fn] = tasks.shift();
    console.log(key, ...(await fn()));
  }
}
await Promise.all([worker(), worker()]);
for (const { r } of selected) {
  const rows = [
    ...((await data.news(r.query, end)) ?? []),
    ...((await data.news(r.counterQuery, end)) ?? []),
  ];
  const more = extra(searchClues(rows, r, end), r);
  if (more && data.gaps.length < 12) {
    const f = await data.filing(more, end);
    const financial = await data.financial(more, end);
    console.log("follow", more, f?.content.length, financial?.length);
  }
}
console.log(
  "calls",
  data.stats().calls,
  "gaps",
  data.gaps.map((g) => [g.label, g.why, g.code]),
  "not queried",
  tasks.length,
);
