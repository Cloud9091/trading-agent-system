import { fileURLToPath } from "node:url";
import { budget } from "./ops/plan.mjs";
import { selection } from "./runtime/config.mjs";
import { folder, isolate, open } from "./swing/db.mjs";
import { grade } from "./swing/grade.mjs";
import { task, tick } from "./swing/ops.mjs";
import { readLatest } from "./swing/rank.mjs";

process.umask(0o077);
const [kind = "status", file] = process.argv.slice(2);
if (
  ![
    "status",
    "tick",
    "online",
    "compare",
    "watch",
    "render",
    "mark",
    "follow",
    "import",
    "evaluate",
  ].includes(kind)
)
  throw Error(
    "swing.mjs status | online | render | follow | compare | watch | mark | evaluate | tick | import FILE",
  );
isolate();
const db = open();
try {
  const now = new Date().toISOString(),
    until = process.env.SWING_RESEARCH_UNTIL;
  if (kind === "status")
    console.log({
      provider: selection().provider,
      model: selection().model || "cli-default",
      usage: budget(db, now),
      last: readLatest(db)?.issued,
    });
  else if (kind === "tick") {
    if (!until || !/^20\d\d-\d\d-\d\d$/.test(until)) throw Error("SWING_RESEARCH_UNTIL date required");
    console.log(await tick(db, now, { until }));
  } else {
    if (kind === "evaluate") grade(db, now);
    console.log(await task(db, kind, now, { file }));
  }
  if (readLatest(db)) console.log(fileURLToPath(new URL("dashboard.html", folder)));
} finally {
  db.close();
}
