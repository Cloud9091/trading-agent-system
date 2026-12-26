import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { root } from "./io.ts";
import type { Run } from "./result.ts";
export function ledger({ id, plan, results, follow }: Run) {
  const db = new DatabaseSync(fileURLToPath(new URL(`runs/${id}/research.sqlite`, root)));
  try {
    db.exec(`PRAGMA foreign_keys=ON;
 BEGIN IMMEDIATE;
 CREATE TABLE IF NOT EXISTS run(id TEXT PRIMARY KEY,policy TEXT,created TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE IF NOT EXISTS receipt(id TEXT PRIMARY KEY,data TEXT);
 CREATE TABLE IF NOT EXISTS observation(id TEXT PRIMARY KEY,day TEXT,feed TEXT,observed TEXT,data TEXT);
 CREATE TABLE IF NOT EXISTS hypothesis(id TEXT PRIMARY KEY,src TEXT REFERENCES observation,day TEXT,topic TEXT,state TEXT,proxy_use TEXT,data TEXT);
 CREATE TABLE IF NOT EXISTS perspective(id TEXT REFERENCES hypothesis,axis TEXT,signal TEXT,condition TEXT,PRIMARY KEY(id,axis));
 CREATE TABLE IF NOT EXISTS checkpoint(id TEXT REFERENCES hypothesis,horizon TEXT,n INTEGER,due TEXT,data TEXT,PRIMARY KEY(id,horizon,n));
 CREATE TABLE IF NOT EXISTS evidence(id TEXT PRIMARY KEY,scope TEXT,day TEXT,data TEXT);
 CREATE TABLE IF NOT EXISTS comparison(arm TEXT PRIMARY KEY,data TEXT);
 CREATE TABLE IF NOT EXISTS missed(day TEXT,target TEXT,why TEXT,captured5 INTEGER,PRIMARY KEY(day,target));
 CREATE TABLE IF NOT EXISTS daily(day TEXT PRIMARY KEY,total INTEGER,selected INTEGER,held INTEGER);`);
    const j = JSON.stringify;
    if (!db.prepare("SELECT id FROM run WHERE id=?").get(id)) {
      db.prepare("INSERT INTO run(id,policy) VALUES(?,?)").run(id, j(plan.policy));
      for (const [k, v] of plan.keys) db.prepare("INSERT INTO receipt VALUES(?,?)").run(k, j(v));
      for (const x of plan.obs)
        db.prepare("INSERT INTO observation VALUES(?,?,?,?,?)").run(x.id, x.day, x.feed, x.observed, j(x));
      for (const c of plan.research.cards) {
        db.prepare("INSERT INTO hypothesis VALUES(?,?,?,?,?,?,?)").run(
          c.id,
          c.x.id,
          c.day,
          c.topic,
          c.state,
          c.proxyUse,
          j(c),
        );
        for (const a of c.changes.dimensions)
          db.prepare("INSERT INTO perspective VALUES(?,?,?,?)").run(
            c.id,
            a.axis,
            j(a),
            j(c.conditions[a.axis]),
          );
      }
      for (const f of follow)
        for (const v of f.checks)
          db.prepare("INSERT INTO checkpoint VALUES(?,?,?,?,?)").run(f.id, v.window, v.n, v.due, j(v));
      for (const x of plan.screen.proof)
        db.prepare("INSERT INTO evidence VALUES(?,?,?,?)").run(x.id, x.scope, x.day, j(x));
      const { missed, dailyLog, ...arms } = results;
      for (const [k, v] of Object.entries(arms))
        db.prepare("INSERT INTO comparison VALUES(?,?)").run(k, j(v));
      for (const x of missed)
        db.prepare("INSERT INTO missed VALUES(?,?,?,?)").run(x.day ?? null, x.target, x.why, +x.captured5);
      for (const x of dailyLog)
        db.prepare("INSERT INTO daily VALUES(?,?,?,?)").run(x.day, x.total, x.selected, x.held);
    }
    if (
      db.prepare("PRAGMA foreign_key_check").get() ||
      db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok"
    )
      throw Error("invalid db");
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}
