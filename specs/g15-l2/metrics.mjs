import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { dir, events, read, scan } from "./common.mjs";

const shared = ["scan"],
  names = { A: [], B: [] },
  results = { A: [], B: [] };
const local = read("local-audit");
for (const [i, x] of events.entries()) {
  shared.push("first-" + i);
  const n = scan.answer.news.find((v) => v.url === x.incident.url);
  const mentioned = new Set([
    ...n.symbols,
    ...scan.answer.ideas.filter((v) => v.sourceUrl === n.url).map((v) => v.symbol),
  ]);
  for (const arm of ["A", "B"]) {
    const report = read("report-" + arm + "-" + i);
    const novel = report.ideas.filter(([symbol]) => !mentioned.has(symbol));
    const eligible = novel.filter(
      ([, role, time, status, review]) =>
        role === "candidate" &&
        time === "rotation" &&
        ["transaction", "attributed"].includes(status) &&
        review,
    );
    const checks = read("critic-" + arm + "-" + i);
    assert.ok(checks.answer && report.review === checks.answer.interest);
    results[arm].push({
      event: n.date,
      roleCounts: report.ideas.length,
      distinct: [...new Set(report.ideas.map((a) => a[0]))],
      newLeads: novel.filter((r) => r[1] === "lead").map((r) => r[0]),
      candidates: report.selected,
      eligible: eligible.map((r) => r[0]),
      counter: report.ideas.filter((r) => r[4]).length,
    });
    names[arm].push(arm + "-" + i, "critic-" + arm + "-" + i);
    if (arm === "B") names.B.push("plan-" + i);
  }
}
function usage(files) {
  const receipts = files.map((k) => read(k).receipt);
  return {
    calls: files.length,
    tokens: receipts.reduce((n, x) => n + x.usage.input_tokens + x.usage.output_tokens, 0),
    cached: receipts.reduce((n, x) => n + x.usage.cached_input_tokens, 0),
    searches: receipts.reduce((n, x) => n + x.searches, 0),
  };
}
const stats = {
  cut: scan.cut,
  results,
  A: usage(shared.concat(names.A)),
  B: usage(shared.concat(names.B)),
  actual: usage(shared.concat(names.A, names.B)),
  feed: read("headlines").length,
  urls: new Set(local.flatMap((x) => x.audit.matches.flatMap((m) => m.items.map((r) => r.url)))).size,
};
console.log(JSON.stringify(stats));
const file = new URL("metrics.json", dir);
if (existsSync(file)) assert.deepEqual(read("metrics"), stats);
else writeFileSync(file, JSON.stringify(stats, null, 2), { flag: "wx" });
