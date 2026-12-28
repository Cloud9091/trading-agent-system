import { execution, isolate } from "./runtime/execution.mjs";

isolate();

import { refreshDashboard } from "./dashboard/view.mjs";
import { journal } from "./memory/journal.mjs";
import { operations, renderOps } from "./ops/brief.mjs";
import { end } from "./ops/plan.mjs";
import { runSlot } from "./ops/worker.mjs";
import { publish } from "./store.mjs";

process.umask(0o077);
if (execution.mode === "shadow") throw Error("Use the offline comparison entry point");
const lane = process.argv[2];
if (!["pulse", "research", "status"].includes(lane)) throw Error("trial.mjs pulse | research | status");

const now = new Date().toISOString();
const db = journal();
try {
  const out = lane === "status" ? null : runSlot(db, lane, now);
  if (out) console.log(JSON.stringify(out));
  if (
    out ||
    lane === "status" ||
    (now > end &&
      db.run("INSERT OR IGNORE INTO operations(lane,due,kind,state) VALUES('end',?,'시험','종료')", end)
        .changes)
  ) {
    const stamp = new Date().toISOString();
    const model = operations(db, stamp);
    publish("operations.html", renderOps(db, stamp, model));
    refreshDashboard(db, stamp, model);
  }
  if (out?.state === "실패") process.exitCode = 1;
} finally {
  db.close();
}
