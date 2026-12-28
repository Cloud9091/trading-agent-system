import { execution, isolate } from "./runtime/execution.mjs";

isolate();

import { fileURLToPath } from "node:url";
import { calendars } from "../../scripts/toss/calendar.mjs";
import { refreshDashboard } from "./dashboard/view.mjs";
import { client } from "./market/live.mjs";
import { renderPulse } from "./market/pulse-brief.mjs";
import { latest, track } from "./market/track.mjs";
import { journal } from "./memory/journal.mjs";
import { publish, root } from "./store.mjs";

process.umask(0o077);
const args = process.argv.slice(2);
if (args.length > 1 || args.some((x) => !["--online", "--replay"].includes(x)))
  throw Error("pulse.mjs [--online | --replay]");
const db = journal();
try {
  const online = args.includes("--online");
  const cut = new Date().toISOString();
  const report = online
    ? await track(
        db,
        await client().catch(() => null),
        cut,
        (rows) => publish("pulse/risk.json", JSON.stringify({ cut, rows })),
        calendars(cut),
      )
    : latest(db);
  if (!report) throw Error("No saved pulse. Run pulse.mjs --online first.");
  if (online) {
    for (const x of report.leads) publish(`pulse/requests/${x.id}.json`, JSON.stringify(x.incident, null, 2));
    publish("pulse/active.json", JSON.stringify(report.leads.map((x) => x.id)));
  }
  publish("pulse.html", renderPulse(report));
  if (online) refreshDashboard(db);
  console.log(
    online ? "created" : "replay",
    report.cut,
    "feed",
    report.feedCount,
    "added",
    report.changes.length,
    "urgent",
    report.risks.filter((x) => x.risk === 2).length,
    "leads",
    report.leads.length,
    "jobs",
    report.jobs,
    "earnings",
    report.companies.length,
    report.gaps,
  );
  console.log(fileURLToPath(new URL("pulse.html", root)));
} finally {
  db.close();
}
