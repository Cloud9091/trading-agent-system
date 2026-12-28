import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

// The daily path owns this one file. It never opens the operating database.
export const home = new URL("../../evaluation/g16/", import.meta.url);
const frozen = ["leads", "stories", "briefs", "universe", "reactions", "observations"];

export function open(file = new URL("daily.sqlite", home)) {
  if (file instanceof URL) mkdirSync(new URL(".", file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS calls(id INTEGER PRIMARY KEY, round TEXT, lane TEXT, started TEXT, finished TEXT,
  status TEXT, prompt TEXT, answer TEXT, receipt TEXT);
CREATE TABLE IF NOT EXISTS leads(id INTEGER PRIMARY KEY, round TEXT, lane TEXT, symbol TEXT, at TEXT, body TEXT, facts TEXT, controls TEXT);
CREATE TABLE IF NOT EXISTS stories(key TEXT, round TEXT, at TEXT, status TEXT, body TEXT, PRIMARY KEY(key, round));
CREATE TABLE IF NOT EXISTS briefs(round TEXT PRIMARY KEY, at TEXT, body TEXT);
CREATE TABLE IF NOT EXISTS universe(day TEXT PRIMARY KEY, at TEXT, body TEXT);
CREATE TABLE IF NOT EXISTS observations(round TEXT PRIMARY KEY, at TEXT, body TEXT);
CREATE TABLE IF NOT EXISTS reactions(round TEXT, symbol TEXT, at TEXT, value TEXT);`);
  for (const t of frozen)
    for (const act of ["UPDATE", "DELETE"])
      db.exec(
        `CREATE TRIGGER IF NOT EXISTS ${t}_${act} BEFORE ${act} ON ${t} BEGIN SELECT RAISE(ABORT,'frozen record'); END;`,
      );
  db.exec(`CREATE TRIGGER IF NOT EXISTS calls_done BEFORE UPDATE ON calls WHEN OLD.status<>'running'
  BEGIN SELECT RAISE(ABORT,'frozen record'); END;`);
  return {
    get: (s, ...a) => db.prepare(s).get(...a),
    all: (s, ...a) => db.prepare(s).all(...a),
    run: (s, ...a) => db.prepare(s).run(...a),
    close: () => db.close(),
  };
}
