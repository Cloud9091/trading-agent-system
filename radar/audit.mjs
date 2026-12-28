import { finishMonitor, startMonitor } from "./monitor.mjs";
import { profile } from "./pipeline.mjs";
import { open } from "./store.mjs";
import { audit } from "./toss.mjs";

const db = open(),
  id = "rotation",
  run = startMonitor(db, id, "audit");
try {
  run.stage = "토스 교차 검증";
  run.toss = await audit(db);
  run.status = run.toss.error || run.toss.issues.length || run.toss.calendar.KR?.error ? "주의" : "완료";
  console.log(JSON.stringify(run.toss));
  if (run.toss.error) process.exitCode = 1;
} finally {
  finishMonitor(db, id, profile(id), run);
  db.close();
}
