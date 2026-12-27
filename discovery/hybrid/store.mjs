import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { context } from "./memory/journal.mjs";
import { selection } from "./runtime/config.mjs";
import { prepare } from "./runtime/provider.mjs";
export const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

import { execution, localPath } from "./runtime/execution.mjs";
export const root = execution.root;
export function read(path) {
  const url = localPath(path);
  if (!existsSync(url)) return;
  const { value, digest } = JSON.parse(readFileSync(url, "utf8"));
  if (digest !== hash(value)) throw Error(`changed record ${path}`);
  return value;
}
export function keep(path, value) {
  const url = localPath(path);
  mkdirSync(new URL(".", url), { recursive: true, mode: 0o700 });
  writeFileSync(url, JSON.stringify({ digest: hash(value), value }), { mode: 0o600, flag: "wx" });
}
export function publish(path, html) {
  const url = localPath(path),
    tmp = localPath(path + process.pid);
  mkdirSync(new URL(".", url), { recursive: true, mode: 0o700 });
  writeFileSync(tmp, html, { mode: 0o600, flag: "wx" });
  renameSync(tmp, url);
}
export async function memo(key, online, produce) {
  const account = context.getStore();
  const billable = ["search", "counter", "update", "market"].includes(key[0]);
  const tracked = account && billable;
  // ir-v1 wraps a model assessment. Quotes, news and price caches stay shared.
  const model = billable || ["probe", "ir-v1"].includes(key[0]);
  let path = `cache/${hash(model ? [...key, selection().experiment] : key)}.json`;
  let old = read(path);
  if (model && old === undefined && selection().legacy) {
    const legacy = `cache/${hash(key)}.json`;
    old = read(legacy);
    if (old !== undefined) path = legacy;
  }
  if (old !== undefined) {
    if (tracked) account.db.settle(path, old);
    return old;
  }
  if (!online || !execution.allowNetwork) throw Error(`not cached: ${key[0]}`);
  if (tracked && account.optional) {
    const { optionalEstimate } = await import("./ops/plan.mjs");
    const { hold } = optionalEstimate(account.db, new Date().toISOString(), key[0], account.reserve);
    if (hold) throw Error("optional hold · " + hold);
  }
  if (billable) await prepare();
  if (tracked) account.db.charge(path, key[0], account.task);
  const result = await produce();
  keep(path, result);
  if (tracked) account.db.settle(path, result);
  return result;
}
