import { blocked } from "../experts/analysis.mjs";
import { id } from "./cases.mjs";
export function recordLead(db, run, stage, x, at, link = null) {
  if (blocked(x, { sources: [] })) return;
  const origin = x.eventKey || x.origin || x.sourceUrl || x.url || x.theme;
  const subject = x.symbol || x.subject || x.follower || x.title;
  if (!origin || !subject) return;
  const premise = x.premise || x.theme || origin;
  const key = id(["I", origin, subject, premise]);
  db.run("INSERT OR IGNORE INTO leads VALUES(?,'I',?,?,?,?)", key, origin, subject, premise, at);
  db.run(
    "INSERT OR IGNORE INTO lead_events(lead,run,stage,observed,link,digest,body) VALUES(?,?,?,?,?,?,?)",
    key,
    run,
    stage,
    at,
    link,
    id(x),
    JSON.stringify(x),
  );
}
export function recordProposals(db, run, a, at) {
  db.tx(() => {
    for (const x of a.fieldIdeas ?? [])
      recordLead(db, run, "field", { ...x, subject: x.field, origin: x.root, premise: x.horizon }, at);
    for (const x of [...a.leads, ...a.companies])
      recordLead(
        db,
        run,
        "proposed",
        { ...x, eventKey: x.eventKey || a.news.find((n) => n.url === x.sourceUrl)?.eventKey },
        at,
      );
  });
}
export function recordHints(db, run, all, hints, at) {
  db.tx(() => {
    for (const k of ["industry", "theme", "publicEvent"])
      for (const x of all[k]) recordLead(db, run, "seen", x, at);
    for (const x of [...hints.themes, ...hints.news]) recordLead(db, run, "sent", x, at);
  });
}
