import { execution, isolate } from "./runtime/execution.mjs";

isolate();
if (!execution.collectPrivate) throw Error("Private collection disabled in development");

import { refreshDashboard } from "./dashboard/view.mjs";
import { init, recall, settings } from "./experts/db.mjs";
import { deepen, nextQuestion } from "./experts/deep.mjs";
import { refresh } from "./experts/follow.mjs";
import { collect, review } from "./experts/operation.mjs";
import { markPaper } from "./experts/paper.mjs";
import { collectSources } from "./experts/sources.mjs";
import { journal } from "./memory/journal.mjs";

process.umask(0o077);
const mode = process.argv[2];
const db = journal();
try {
  init(db);
  if (mode === "collect") console.log(await collect(db));
  else if (mode === "collect-x") {
    const config = settings();
    console.log(await collectSources(db, config, { onlyX: true }));
    if ((config.x?.mode ?? "chrome") === "chrome" && config.sources.some((s) => s.startsWith("x:"))) {
      const cycle = JSON.parse(recall(db, "x/lifecycle"));
      console.log("X Chrome", JSON.stringify(cycle));
      if (!cycle.verified || !cycle.tabClosed || cycle.complete !== cycle.accounts) process.exitCode = 1;
    }
  } else if (["review", "compare"].includes(mode)) console.log(await review(db, mode === "compare"));
  else if (mode === "mark") {
    await refresh(db);
    markPaper(db, new Date().toISOString());
  } else if (mode === "deep") {
    const q = nextQuestion(db);
    if (q) await deepen(db, q);
  } else throw Error("expert.mjs collect | collect-x | review | compare | deep | mark");
  refreshDashboard(db);
} finally {
  db.close();
}
