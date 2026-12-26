import { spawnSync } from "node:child_process";
import { publishPages } from "./dashboard/pages.mjs";
import { refreshDashboard } from "./dashboard/view.mjs";
import { journal } from "./memory/journal.mjs";
import { operations, renderOps } from "./ops/brief.mjs";
import { end } from "./ops/plan.mjs";
import { runSlot } from "./ops/worker.mjs";
import { publish } from "./store.mjs";

process.umask(0o077);

import { lab } from "./runtime/paths.mjs";

const lane = process.argv[2];
if (lab) {
  if (lane !== "discovery" || process.argv.length !== 3) throw Error("lab only supports discovery");
  if (lab === "coverage") await import("./runtime/coverage.mjs");
  else if (lab === "observed") await import("./runtime/observed.mjs");
  else await import("./market.mjs");
} else {
  if (!["pulse", "research", "status"].includes(lane)) throw Error("trial.mjs pulse | research | status");
  const label = `local.tradingagents.pilot.${lane}`;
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
      if (lane !== "status" && process.env.TRADING_PILOT_JOB === label) {
        try {
          console.log("Pages", await publishPages(db, stamp, model));
        } catch (error) {
          // Never log raw Git errors or data rejected by the public renderer.
          const stage = /private data|public encoding|Unexpected link|Missing public briefing/.test(
            error.message,
          )
            ? "public-content-check"
            : /git /.test(error.message)
              ? "git"
              : "render-or-config";
          console.error("Pages publication failed", stamp, stage);
          process.exitCode = 1;
        }
      }
    }
    if (out?.state === "실패") process.exitCode = 1;
    // Private collection never causes a Pages upload and cannot delay the separate pulse job.
    if (lane === "research" && process.env.TRADING_PILOT_JOB === label && now <= end) {
      try {
        const { scheduled } = await import("./experts/operation.mjs");
        if (await scheduled(db, new Date().toISOString())) refreshDashboard(db);
      } catch {
        console.error("Private observation unavailable", new Date().toISOString());
      }
    }
  } finally {
    db.close();
  }

  // Retire the timer in this login session. The two owned plists remain removable via schedule.py.
  if (now > end && process.env.TRADING_PILOT_JOB === label)
    spawnSync("/bin/launchctl", ["bootout", `gui/${process.getuid()}/${label}`], { timeout: 10000 });
}
