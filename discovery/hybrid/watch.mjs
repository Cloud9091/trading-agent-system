import { execution, isolate } from "./runtime/execution.mjs";

isolate();

import { readFileSync } from "node:fs";
import { hash } from "../domain.ts";
import { refreshDashboard } from "./dashboard/view.mjs";
import { present } from "./memory/brief.mjs";
import { journal } from "./memory/journal.mjs";
import { recheck, requestScan } from "./memory/recheck.mjs";
import { drain, enqueue, expire, history, paths, seed } from "./memory/watch.mjs";
import { read, root } from "./store.mjs";

process.umask(0o077);
const args = process.argv.slice(2);
if (
  args.some((x) => x.startsWith("--") && !["--online", "--deep"].includes(x)) ||
  (args.includes("--deep") && !args.includes("--online"))
)
  throw Error("watch.mjs [file.json] [--online [--deep]]");
const db = journal();
try {
  const key = readFileSync(new URL("CURRENT", root), "utf8").trim();
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error("bad snapshot");
  const run = read(`runs/${key}.json`);
  if (!run || hash(run) !== key) throw Error("bad snapshot");
  console.log("seed", seed(db, run, key));
  for (const f of args.filter((x) => !x.startsWith("--"))) {
    for (const x of [JSON.parse(readFileSync(f, "utf8"))].flat()) enqueue(db, x);
  }
  if (args.includes("--online")) await drain(db, true);
  expire(db);
  if (args.includes("--deep")) {
    requestScan(db);
    await recheck(db);
    await drain(db, true);
  }
  console.log("watch.html", present(db) ? "published" : "unchanged");
  refreshDashboard(db);
  for (const p of paths(db)) {
    const h = history(db, p.id);
    console.log(p.symbol, h.length, h.at(-1).summary);
  }
} finally {
  db.close();
}
