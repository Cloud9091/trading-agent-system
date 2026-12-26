// Price coverage audit, after a decision. Cannot issue a forecast or call an LLM.
import { DatabaseSync } from "node:sqlite";
import { snapshot } from "../market/followers.mjs";
import { inspectCoverage } from "../market/questions.mjs";
import { publish, read } from "../store.mjs";
import { lab, rootURL } from "./paths.mjs";

if (lab !== "coverage") throw Error("coverage only");
const db = new DatabaseSync(new URL("watch.sqlite", rootURL), { readOnly: true });
const row = db.prepare("SELECT id,cutoff FROM market_views ORDER BY cutoff DESC LIMIT 1").get();
db.close();
const input = read("market/evidence-" + row.id + ".json");
if (!input) throw Error("public observation required");
const tape = snapshot(row.cutoff);
const { queue, quotes, counts } = await inspectCoverage(input.questions, tape, row.cutoff);
const result = {
  cut: row.cutoff,
  observed: new Date().toISOString(),
  reason: "사후 누락 진단. 기사 자동 태그와 시세만 대조. 사업 수혜 확인 전이며 실시간 독립 판단에 미사용.",
  checked: queue.length,
  counts,
  quotes,
  queue,
};
publish("coverage.json", JSON.stringify(result, null, 2));
console.log(result.counts);
