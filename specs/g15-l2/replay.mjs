// Verify the runtime path with no network, using the same scan, texts, receipts and model answers.

import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { cut, dir, events, h, news, read, scan } from "./common.mjs";

const { journal } = await h("memory/journal", "B");
const { hash } = await h("store", "B");
const { research } = await h("research", "B");
const { saveResearch } = await h("memory/ideas", "B");
const { prepareExpansion } = await h("market/discovery", "B");
const { actions } = await h("market/view", "B");
const { fromScan } = await h("market/ideas", "B");
const { reviewArgs } = await h("review", "B");
const { researchRequest } = await h("search", "B");
const { request } = await h("market/scan", "B");
const { request: baselineRequest } = await h("market/scan", "A");
assert.equal(request(scan.cut), baselineRequest(scan.cut));
const db = journal(":memory:", 8);
const headlines = read("headlines");
for (const x of headlines)
  db.run("INSERT OR IGNORE INTO signals VALUES(?,?,NULL,?,?,?)", hash(x), x.url, x.at, 0, JSON.stringify(x));
const view = {
  news: news.map((x) => ({ ...x, proof: { status: "unverified" } })),
  paths: events.map((x, i) => ({ sourceUrl: x.incident.url, ...read("plan-" + i).answer })),
  selection: fromScan(scan.answer, news, scan.receipt.at),
};
db.run(
  "INSERT INTO market_views VALUES(?,?,?,?,?,?)",
  "day",
  cut,
  scan.cut,
  scan.receipt.at,
  null,
  JSON.stringify(view),
);
for (const x of actions(view))
  db.run(
    "INSERT INTO market_actions VALUES(?,?,?,?,'ready')",
    x.id,
    "day",
    x.kind,
    JSON.stringify(x.payload),
  );
const result = [];
for (const [i, item] of events.entries()) {
  const first = read("first-" + i),
    second = read("B-" + i),
    p = read("expansion-" + i);
  const saved = read("report-B-" + i),
    critic = read("critic-B-" + i);
  let j = 0,
    plan,
    reviewed = false;
  const get = async (...args) => read("toss-" + hash(args));
  const data = await research(item.incident, cut, false, {
    expand: async (event, answer) => {
      plan = await prepareExpansion(db, event, answer, { get, recorded: p.recorded });
      assert.equal(plan.digest, p.digest);
      assert.deepEqual(plan.selected, p.selected);
      return plan;
    },
    search: async (event, day, _online, prior, extra) => {
      if (prior) {
        assert.deepEqual(extra, p.task);
        assert.equal(
          researchRequest(event, day, prior, true, extra).request,
          researchRequest(event, day, prior, true, p.task).request,
        );
      }
      return prior ? second : first;
    },
    checkCompany: async (f) => ({ ...f, status: "unavailable", values: null }),
    checkSection: async () => null,
    verify: async () => ({ status: saved.proofs[j++] }),
    critique: async (d) => {
      const [system, text] = reviewArgs(d);
      assert.equal(hash([system, text, "gpt-6.2-sol"]), critic.key);
      reviewed = true;
      return critic;
    },
  });
  assert.ok(reviewed);
  assert.equal(data.rounds.length, 2);
  const run = saveResearch(db, data, critic.receipt.at);
  assert.equal(run, saved.run);
  const audit = JSON.parse(db.get("SELECT payload FROM discovery_reviews WHERE run=?", run).payload);
  const qualified = data.selection.candidates.filter(
    (x) => x.review && ["attributed", "transaction"].includes(x.verification.status),
  );
  console.log(
    i,
    "checked",
    audit.examined,
    "matches",
    audit.matches.length,
    "tags",
    audit.matches.flatMap((x) => x.items).length,
    "local",
    audit.queries.map((x) => [x.symbol, x.status]),
    "qualified",
    qualified.length,
  );
  result.push({ run, audit, qualified: qualified.map((x) => x.symbol) });
}
assert.deepEqual(db.all("PRAGMA foreign_key_check"), []);
db.close();
const f = new URL("local-audit.json", dir);
if (existsSync(f)) assert.deepEqual(read("local-audit"), result);
else writeFileSync(f, JSON.stringify(result), { flag: "wx" });
