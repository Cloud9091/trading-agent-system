import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { boot } from "../../../specs/investing/contracts.ts";
import { importLegacy } from "./cases.mjs";
import profile from "./research.json" with { type: "json" };

boot([profile], ["research@v2"]);
export const context = new AsyncLocalStorage();
export const day = () => new Date().toISOString().slice(0, 10);

import { measured, rootURL } from "../runtime/paths.mjs";
export function journal(file = new URL("watch.sqlite", rootURL)) {
  if (file instanceof URL) mkdirSync(new URL(".", file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;");
  if (!db.prepare("PRAGMA user_version").get().user_version)
    db.exec(readFileSync(new URL("./001.sql", import.meta.url), "utf8"));
  if (db.prepare("PRAGMA user_version").get().user_version === 1)
    db.exec(readFileSync(new URL("./002.sql", import.meta.url), "utf8"));
  if (db.prepare("PRAGMA user_version").get().user_version === 2)
    db.exec(readFileSync(new URL("./003.sql", import.meta.url), "utf8"));
  if (db.prepare("PRAGMA user_version").get().user_version === 3)
    db.exec(readFileSync(new URL("./004.sql", import.meta.url), "utf8"));
  if (db.prepare("PRAGMA user_version").get().user_version === 4)
    db.exec(readFileSync(new URL("./005.sql", import.meta.url), "utf8"));
  if ((measured || file === ":memory:") && db.prepare("PRAGMA user_version").get().user_version === 5)
    db.exec(readFileSync(new URL("./006.sql", import.meta.url), "utf8"));
  const get = (s, ...args) => db.prepare(s).get(...args);
  const all = (s, ...args) => db.prepare(s).all(...args);
  const run = (s, ...args) => db.prepare(s).run(...args);
  function tx(f) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const r = f();
      db.exec("COMMIT");
      return r;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  function queue(id, path, kind, input, priority) {
    return run(
      "INSERT OR IGNORE INTO jobs(id,path,kind,input,priority) VALUES(?,?,?,?,?)",
      id,
      path,
      kind,
      JSON.stringify(input),
      priority,
    ).changes;
  }
  function claim(id, now = Date.now()) {
    return tx(() => {
      const task = get("SELECT * FROM jobs WHERE id=?", id);
      if (!task || !["ready", "running", "budget"].includes(task.status)) return;
      if (get("SELECT 1 FROM jobs WHERE status='running' AND lease>?", now)) return;
      const owner = randomUUID();
      run(
        "UPDATE jobs SET status='running',owner=?,lease=?,detail=NULL WHERE id=?",
        owner,
        now + profile.timeoutMs + 60000,
        id,
      );
      return { ...task, owner, input: JSON.parse(task.input) };
    });
  }
  function finish(t, status, detail = null, commit = () => {}) {
    return tx(() => {
      if (
        !run(
          "UPDATE jobs SET status=?,detail=?,lease=NULL WHERE id=? AND owner=? AND status='running'",
          status,
          detail,
          t.id,
          t.owner,
        ).changes
      )
        throw Error("stale worker");
      return commit();
    });
  }
  function charge(id, kind, task, today = day()) {
    return tx(() => {
      if (get("SELECT 1 FROM calls WHERE id=?", id)) throw Error("unsettled call");
      if (["market", "search"].includes(kind) && !profile.tools.includes("publicSearch"))
        throw Error("TOOL_DENIED");
      const rows = all("SELECT * FROM calls WHERE day=?", today);
      if (rows.some((x) => x.status !== "ok" && (x.kind !== "insight" || kind === "insight")))
        throw Error("unsettled call");
      const used = rows.filter((x) => x.kind === kind);
      if (
        kind === "insight"
          ? used.length >= 3
          : kind === "market"
            ? used.length >= 1
            : kind === "update"
              ? used.length >= 8
              : rows.some(
                  (x) =>
                    x.kind !== "insight" && x.kind !== "update" && x.kind !== "market" && x.task !== task,
                ) || used.length >= (kind === "search" ? 2 : 1)
      )
        throw Error("daily budget");
      if (!measured && rows.reduce((s, x) => s + (JSON.parse(x.usage)?.tokens ?? 0), 0) >= profile.tokenCap)
        throw Error("daily budget");
      run("INSERT INTO calls VALUES(?,?,?,?, 'pending',NULL,?)", id, today, kind, task, Date.now());
    });
  }
  function settle(id, result) {
    const { usage: u, provider, model, experiment } = result.receipt ?? {};
    const tokens = (u?.input_tokens ?? u?.input) + (u?.output_tokens ?? u?.output);
    run(
      "UPDATE calls SET usage=?,status=? WHERE id=? AND status='pending'",
      JSON.stringify({ tokens, ...u, provider, model, experiment }),
      Number.isSafeInteger(tokens) && tokens > 0 ? "ok" : "unknown",
      id,
    );
  }
  const api = { get, all, run, tx, queue, claim, finish, charge, settle, close: () => db.close() };
  if (!get("SELECT 1 FROM case_imports WHERE source='v4'")) {
    importLegacy(api);
    run("INSERT OR IGNORE INTO case_imports VALUES('v4')");
  }
  return api;
}
