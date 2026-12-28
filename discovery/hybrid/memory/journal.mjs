import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { boot } from "../../../specs/investing/contracts.ts";
import profile from "./research.json" with { type: "json" };

boot([profile], ["research@v2"]);
// UTC, 호출 전 기준. An accepted call may overshoot its own pool.
const reserve = 16000;
export const limits = Object.freeze({
  research: profile.tokenCap - reserve,
  counter: reserve,
  market: Infinity,
});
const poolOf = (kind) => (kind === "market" || kind === "counter" ? kind : "research");
const callsPerDay = { market: 1, search: 2, counter: 1, update: 8, insight: 3 };
export function allowance(rows, kind, task) {
  const tokens = { market: 0, research: 0, counter: 0 };
  let unknown = false;
  for (const row of rows) {
    const used = JSON.parse(row.usage)?.tokens;
    if (row.status !== "ok" || !Number.isSafeInteger(used) || used <= 0) {
      if (row.kind !== "insight" || kind === "insight") unknown = true;
    } else tokens[poolOf(row.kind)] += used;
  }
  const pool = poolOf(kind);
  const exhausted = tokens[pool] >= limits[pool];
  const full = rows.filter((x) => x.kind === kind).length >= (callsPerDay[kind] ?? Infinity);
  const conflict =
    task !== undefined &&
    ["search", "counter"].includes(kind) &&
    rows.some((x) => ["search", "counter"].includes(x.kind) && x.task !== task);
  const hold = unknown
    ? "사용량 미확인"
    : exhausted
      ? pool === "research"
        ? "조사 일일 예산 도달"
        : "반론 일일 예산 도달"
      : full || conflict
        ? kind === "market"
          ? "오늘 탐색 사용"
          : "일일 호출 제한"
        : "";
  return {
    tokens,
    total: tokens.market + tokens.research + tokens.counter,
    remaining: limits[pool] - tokens[pool],
    unknown,
    hold,
  };
}
export const context = new AsyncLocalStorage();
export const day = () => new Date().toISOString().slice(0, 10);

import { checkDatabase, execution } from "../runtime/execution.mjs";
export function journal(file = new URL("watch.sqlite", execution.root), target = execution.schema) {
  if (![4, 5, 6, 7, 8].includes(target)) throw Error("Unsupported storage version");
  checkDatabase(file);
  if (file instanceof URL) mkdirSync(new URL(".", file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;");
    const version = () => db.prepare("PRAGMA user_version").get().user_version;
    if (target === 8 && version() !== 0 && version() < 8)
      throw Error("v8 requires a fresh development database");
    if (version() > target) throw Error("Store newer than requested version");
    for (let i = version() + 1; i <= target; i++) {
      db.exec(readFileSync(new URL("./00" + i + ".sql", import.meta.url), "utf8"));
      if (version() !== i) throw Error("Migration failed");
    }
  } catch (e) {
    db.close();
    throw e;
  }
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
      const state = allowance(rows, kind, task);
      if (state.unknown) throw Error("unsettled call");
      if (state.hold) throw Error("daily budget");
      run("INSERT INTO calls VALUES(?,?,?,?, 'pending',NULL,?)", id, today, kind, task, Date.now());
    });
  }
  function settle(id, result) {
    const {
      usage: u,
      provider,
      model,
      experiment,
      searches,
      elapsedMs,
      searchControl,
      searchLimit,
    } = result.receipt ?? {};
    const tokens = (u?.input_tokens ?? u?.input) + (u?.output_tokens ?? u?.output);
    run(
      "UPDATE calls SET usage=?,status=? WHERE id=? AND status='pending'",
      JSON.stringify({
        tokens,
        ...u,
        provider,
        model,
        experiment,
        searches,
        elapsedMs,
        searchControl,
        searchLimit,
      }),
      Number.isSafeInteger(tokens) && tokens > 0 ? "ok" : "unknown",
      id,
    );
  }
  return { get, all, run, tx, queue, claim, finish, charge, settle, close: () => db.close() };
}
