import { mkdirSync } from "node:fs";
import { journal } from "../memory/journal.mjs";
import { root } from "../store.mjs";
export const folder = new URL("../../../evaluation/g14/", import.meta.url);
export function open(file = new URL("swing.sqlite", folder)) {
  if (file instanceof URL) mkdirSync(new URL(".", file), { recursive: true, mode: 0o700 });
  const db = journal(file);
  db.tx(() => {
    for (const sql of [
      "CREATE TABLE IF NOT EXISTS swing_calls(id TEXT PRIMARY KEY,cut TEXT,body TEXT)",
      "CREATE TABLE IF NOT EXISTS swing_runs(id TEXT PRIMARY KEY,cut TEXT,issued TEXT,experiment TEXT,body TEXT)",
      "CREATE TABLE IF NOT EXISTS swing_revisions(id TEXT PRIMARY KEY,arm TEXT,caseid TEXT,issued TEXT,body TEXT)",
      "CREATE INDEX IF NOT EXISTS swing_lookup ON swing_revisions(arm,caseid,issued)",
      "CREATE TABLE IF NOT EXISTS swing_cohorts(release TEXT,arm TEXT,body TEXT,PRIMARY KEY(release,arm))",
      "CREATE TABLE IF NOT EXISTS swing_delivery(release TEXT,arm TEXT,at TEXT,PRIMARY KEY(release,arm))",
      "CREATE TABLE IF NOT EXISTS swing_marks(release TEXT,arm TEXT,symbol TEXT,horizon INTEGER,status TEXT,body TEXT,PRIMARY KEY(release,arm,symbol,horizon))",
      "CREATE TABLE IF NOT EXISTS swing_feedback(id INTEGER PRIMARY KEY,release TEXT,symbol TEXT,action TEXT,at TEXT,body TEXT)",
      "CREATE TABLE IF NOT EXISTS swing_tape(symbol TEXT,day TEXT,body TEXT,PRIMARY KEY(symbol,day))",
      "CREATE TABLE IF NOT EXISTS swing_pairs(id TEXT PRIMARY KEY,cut TEXT,body TEXT)",
      "CREATE TABLE IF NOT EXISTS swing_slots(id TEXT PRIMARY KEY,cut TEXT,done TEXT)",
      "CREATE TABLE IF NOT EXISTS swing_pulses(id TEXT PRIMARY KEY,observed TEXT,body TEXT)",
    ])
      db.run(sql);
  });
  return db;
}
export function isolate() {
  root.href = folder.href;
}
