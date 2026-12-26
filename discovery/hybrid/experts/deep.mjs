import { context, journal } from "../memory/journal.mjs";
import { seed } from "../memory/watch.mjs";
import { research } from "../research.mjs";
import { hash, root } from "../store.mjs";
import { latestRound, privateTable, recall, remember } from "./db.mjs";
import { lastMark } from "./follow.mjs";

// Only public issuer facts are passed to web research. Neither the post nor a private assessment is a source URL.
export function nextQuestion(db) {
  if (!privateTable(db)) return;
  const round = latestRound(db),
    mark = lastMark(db);
  if (!round || mark?.round !== round.id) return;
  for (const path of round.answer.paths) {
    if (!path.sources.length || ["기각", "유지"].includes(path.change)) continue;
    const firm = mark.firms.find((f) => path.symbols.includes(f.symbol) && f.values?.current?.url);
    if (!firm) continue;
    const doc = firm.values.current;
    const id = hash([path.path, doc.url]);
    if (recall(db, `deep/${id}`)) continue;
    return {
      id,
      path: path.path,
      priority: path.priority,
      event: {
        id: `issuer-${id.slice(0, 15)}`,
        day: doc.available.slice(0, 10),
        url: doc.url,
        event:
          firm.symbol +
          " reported quarterly results for " +
          doc.end +
          ". Verify customer spending, financing, adoption, profit transmission and bottleneck suppliers in recent filings and orders.",
      },
    };
  }
}
export async function deepen(db, task, run = research, privateDb) {
  const cut = new Date().toISOString();
  const result = await context.run({ db, task: task.id }, () => run(task.event, cut.slice(0, 10), true));
  const report = { created: new Date().toISOString(), cases: [result] };
  if (!result.rounds.length) throw Error("no research");
  const side = privateDb ?? journal(new URL("experts/companies.sqlite", root));
  try {
    seed(side, report, hash(report));
    remember(db, `deep/${task.id}`, JSON.stringify({ path: task.path, report }));
    remember(db, "lastDeep", task.id);
  } finally {
    if (!privateDb) side.close();
  }
}
