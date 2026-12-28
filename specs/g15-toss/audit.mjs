// Recheck the saved experiment from the raw replies. No credential, network or LLM access.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fromResearch } from "../../discovery/hybrid/market/ideas.mjs";

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const root = "../../evaluation/g15-toss/";
const read = (f) => JSON.parse(readFileSync(f));
const raw = (f) => read(root + f + ".json");
const key = read("key.json"),
  cases = read("cases.json"),
  market = raw("market"),
  result = raw("result"),
  stress = raw("stress");
assert.equal(key.flat().length, 7);
assert.equal(cases.length, 8);
assert.equal(result.rows.length, 64);
assert.equal(new Set(result.rows.map((x) => x.conf + x.n)).size, 64);
const ids = ["KEB", "ARU", "ZID", "OPW", "NYZ", "FOL"];
const add = (a, b) => a + b;
const total = (a) => a.reduce(add, 0);
const sorted = (a) => [...a].sort();
const inputHash = createHash("sha256")
  .update(readFileSync(root + "market.json"))
  .digest("hex");
assert.equal(inputHash, "edee948abb9f19e1ddf9a0d21280f6260ced5164fcb8139e29bd94bc2e6ee7e9");
const firms = new Set(
  market.meta.filter((m) => m.securityType === "STOCK" && m.status === "ACTIVE").map((m) => m.symbol),
);
const ranks = Object.entries(market.ranks)
  .filter(([k]) => k.startsWith("1d"))
  .flatMap(([, v]) => v.ids)
  .filter((x) => firms.has(x));
assert.equal(new Set(market.panels.flatMap((x) => x[2].split(" "))).size, 24);
const report = [];
const csv = [
  "arm,order,case,selected_1_based,truth_1_based,candidates_1_based,reached,miss,extra,hot_false,exact,stress_reached",
];
for (const arm of "ABCD") {
  const symbols = new Set(market.base);
  let coverage = 0;
  for (const [id, , targets] of market.panels) {
    const pool = new Set(market.base);
    if (arm === "B" || arm === "D") for (const x of market.sets[id]) if (firms.has(x)) pool.add(x);
    if (arm === "C" || arm === "D") for (const x of ranks) pool.add(x);
    for (const x of pool) symbols.add(x);
    coverage += targets.split(" ").filter((x) => pool.has(x)).length;
  }
  const metrics = { arm, pool: symbols.size, coverage };
  for (const order of ["f", "r"]) {
    const conf = arm + order;
    const rows = result.rows.filter((p) => p.conf === conf).sort((a, b) => a.n - b.n);
    assert.equal(rows.length, 8);
    for (const p of rows) {
      const n = p.n;
      const selected = (kind) =>
        raw(kind + "/" + conf)
          .answer.choices.find((x) => x.caseNo === n + 1)
          .symbols.map((s) => (ids.indexOf(s) + n) % 6);
      assert.deepEqual(sorted(selected("answers")), sorted(p.indices));
      const shortlist = selected("stress");
      assert.equal(key[n].filter((i) => shortlist.includes(i)).length, stress[conf].reached[n]);
      const answer = raw("answers/" + p.key).answer;
      assert(answer.ideas.every((i) => p.indices.some((j) => ids[(j + n * 5) % 6] === i.symbol)));
      const packet = fromResearch({ url: "https://public.example/notice" }, [{ answer }], [], "2026-12-21");
      const actual = new Set(packet.candidates.map((i) => (ids.indexOf(i.symbol) + n) % 6));
      assert.deepEqual(sorted(actual), sorted(p.picked));
      const hit = key[n].filter((i) => p.indices.includes(i)).length;
      const miss = key[n].filter((i) => !actual.has(i)).length;
      const extra = [...actual].filter((i) => !key[n].includes(i)).length;
      assert.deepEqual([hit, miss, extra, +(miss + extra === 0)], [p.hit, p.miss, p.bad.length, p.exact]);
      const show = (xs) =>
        sorted(xs)
          .map((i) => i + 1)
          .join("|");
      csv.push(
        [
          arm,
          order,
          n + 1,
          show(p.indices),
          show(key[n]),
          show(actual),
          hit,
          miss,
          extra,
          p.hot,
          p.exact,
          stress[conf].reached[n],
        ].join(","),
      );
    }
    const stat = result.summaries[conf];
    assert.equal(stat.exact, total(rows.map((p) => p.exact)));
    assert.equal(stat.reach, total(rows.map((p) => p.hit)));
    metrics[order] = [
      stat.reach,
      stat.exact,
      stat.extra,
      stat.miss,
      stat.hot,
      stat.abstain,
      stat.both,
      stat.loss,
      stress[conf].total,
      stat.usage[0] + stat.usage[2],
    ];
  }
  report.push(metrics);
}
const files = ["answers", "stress"].flatMap((d) =>
  readdirSync(root + d)
    .filter((f) => f.endsWith(".json"))
    .map((f) => d + "/" + f),
);
const receipts = files.map((f) => read(root + f).receipt);
assert(receipts.every((r) => r.searches === 0 && r.tools.length === 0 && r.usage));
assert.equal(receipts.length, result.calls + 8);
const totals = ["input_tokens", "cached_input_tokens", "output_tokens", "reasoning_output_tokens"].map((k) =>
  total(receipts.map((r) => r.usage[k] ?? 0)),
);
console.log(JSON.stringify({ report, requests: files.length, totals, tokens: totals[0] + totals[2] }));
const output = csv.join("\n") + "\n";
if (process.argv.includes("--save"))
  writeFileSync("../../docs/investing/g15-toss/decisions.csv", output, { flag: "wx" });
else assert.equal(readFileSync("../../docs/investing/g15-toss/decisions.csv", "utf8"), output);
