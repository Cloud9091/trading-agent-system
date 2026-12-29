import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { context } from "./memory/journal.mjs";
import { selection } from "./runtime/config.mjs";
import { prepare } from "./runtime/provider.mjs";
export const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export const root = new URL("../../evaluation/g13/", import.meta.url);
export function read(path) {
  const url = new URL(path, root);
  if (!existsSync(url)) return;
  const { value, digest } = JSON.parse(readFileSync(url, "utf8"));
  if (digest !== hash(value)) throw Error(`changed record ${path}`);
  return value;
}
export function keep(path, value) {
  const url = new URL(path, root);
  mkdirSync(new URL(".", url), { recursive: true, mode: 0o700 });
  writeFileSync(url, JSON.stringify({ digest: hash(value), value }), { mode: 0o600, flag: "wx" });
}
export function publish(path, html) {
  const url = new URL(path, root),
    tmp = new URL(path + process.pid, root);
  mkdirSync(new URL(".", url), { recursive: true, mode: 0o700 });
  writeFileSync(tmp, html, { mode: 0o600, flag: "wx" });
  renameSync(tmp, url);
}
// Remembers since when the public page has been stuck. Returns whether the local page needs a redraw.
const halt = "pages-halted.json";
export function haltedPages() {
  try {
    return JSON.parse(readFileSync(new URL(halt, root), "utf8"));
  } catch {}
}
export function markPages(stage, now) {
  const old = haltedPages();
  if (stage) publish(halt, JSON.stringify({ since: old?.since ?? now, stage }));
  else if (old) rmSync(new URL(halt, root), { force: true });
  return Boolean(stage || old);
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
  if (!online) throw Error(`not cached: ${key[0]}`);
  if (billable) await prepare();
  if (tracked) account.db.charge(path, key[0], account.task);
  const result = await produce();
  keep(path, result);
  if (tracked) account.db.settle(path, result);
  return result;
}
