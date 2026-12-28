import { execution, isolate } from "./runtime/execution.mjs";

isolate();

import { publishPages } from "./dashboard/pages.mjs";
import { journal } from "./memory/journal.mjs";
import { operations } from "./ops/brief.mjs";

process.umask(0o077);
const db = journal();
try {
  const stamp = new Date().toISOString();
  console.log("Pages", await publishPages(db, stamp, operations(db, stamp), process.argv[2] !== "--deploy"));
} finally {
  db.close();
}
