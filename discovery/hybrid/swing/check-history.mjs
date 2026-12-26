// Offline validation only. The live research runner never imports this file.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { open } from "./db.mjs";
import { regime } from "./regime.mjs";

const previous = new URL("../../../evaluation/regime-replay/", import.meta.url);
const data = JSON.parse(
  execFileSync(
    "python3",
    [
      "-c",
      `import market,json
print(json.dumps([[d,{**prices,'VIX':v,'VIX3M':three}]for d,prices,v,three in market.feed() if '2023-01-01'<=d<='2026-12-24']))`,
    ],
    { cwd: fileURLToPath(previous), encoding: "utf8", maxBuffer: 3000000 },
  ),
);
const records = readFileSync(new URL("states.jsonl", previous), "utf8")
  .trim()
  .split("\n")
  .map(JSON.parse)
  .filter((x) => x.day >= "2024-12-25" && x.day <= "2026-12-24");
const db = open(":memory:");
db.tx(() => {
  for (const [day, prices] of data)
    for (const [s, close] of Object.entries(prices))
      db.run("INSERT INTO swing_tape VALUES(?,?,?)", s, day, JSON.stringify({ day, close }));
});
const counts = {};
for (const a of records) {
  const x = regime(db, a.day);
  assert.equal(x.state, a.state, a.day);
  assert.equal(x.shock, a.shock, a.day);
  assert.equal(x.hot, a.hot, a.day);
  counts[x.state] = (counts[x.state] || 0) + 1;
}
assert.equal(records.length, 501);
console.log("Same-day regime, shock and heat labels match in", records.length, "sessions", counts);
db.close();
