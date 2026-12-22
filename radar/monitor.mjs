import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, renameSync, statfsSync, statSync, writeFileSync } from "node:fs";
import { totalmem } from "node:os";
import { usage } from "./control.mjs";
import { record, state } from "./store.mjs";

export function startMonitor(db, id, action) {
  const run = { action, stage: "시세 수집", status: "실패", start: new Date().toISOString() };
  if (id === "rotation" && action !== "view") record(db, id, "ops-start", run.start, run, run.start);
  return run;
}
export function recentRuns(db, id) {
  return db
    .prepare(`SELECT a.body start,b.body finish FROM records a LEFT JOIN records b
 ON a.profile=b.profile AND b.layer='ops-end' AND a.period=b.period
 WHERE a.profile=? AND a.layer='ops-start' ORDER BY a.issued DESC LIMIT 90`)
    .all(id)
    .map((r) => (r.finish ? JSON.parse(r.finish) : { ...JSON.parse(r.start), status: "종료 미확인" }));
}
export function finishMonitor(db, id, cfg, run) {
  if (id !== "rotation" || (process.argv.includes("--public") && run.action === "view")) return;
  if (run.action !== "view") {
    const cpu = process.cpuUsage();
    const disk = statfsSync(state);
    const files = readdirSync(state, { withFileTypes: true }).filter((f) => f.isFile());
    const size = (name) => statSync(state + name, { throwIfNoEntry: false })?.size ?? 0;
    const stats = {
      ...run,
      ms: Math.round(process.uptime() * 1000),
      cpu: (cpu.user + cpu.system) / 1e6,
      peak: process.resourceUsage().maxRSS * 1024,
      free: disk.bavail * disk.bsize,
      db: size("radar.db"),
      storage: files.reduce((n, f) => n + size(f.name), 0),
    };
    record(db, id, "ops-end", run.start, stats);
  }
  const ledger = usage(db);
  const loaded =
    process.platform === "darwin" &&
    spawnSync("/bin/launchctl", ["print", "gui/" + process.getuid() + "/local.tradingagents.radar"])
      .status === 0;
  const data = {
    created: new Date().toISOString(),
    loaded,
    ram: totalmem(),
    runs: recentRuns(db, id),
    spent: ledger.spent,
    limits: cfg.v2?.limits,
    jobs: ledger.jobs.slice(0, 30),
  };
  const html = readFileSync(new URL("operations.html", import.meta.url), "utf8")
    .replace("/*CSS*/", () => readFileSync(new URL("ui.css", import.meta.url), "utf8"))
    .replace("/*UI*/", () => readFileSync(new URL("operations.js", import.meta.url), "utf8"))
    .replace("__OPERATIONS__", () => JSON.stringify(data).replaceAll("<", "\\u003c"));
  const file = state + "operations.html";
  writeFileSync(file + "." + process.pid, html);
  renameSync(file + "." + process.pid, file);
}
