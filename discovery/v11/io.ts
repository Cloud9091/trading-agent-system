import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { hash } from "../domain.ts";
export const root = new URL("../../evaluation/g11/", import.meta.url);
export function put(file: string, item: unknown) {
  const path = new URL(file, root);
  mkdirSync(new URL(".", path), { recursive: true, mode: 0o700 });
  const json = JSON.stringify(item);
  if (existsSync(path)) {
    if (readFileSync(path, "utf8") !== json) throw Error(`immutable file ${file}`);
    return;
  }
  writeFileSync(path, json, { flag: "wx", mode: 0o600 });
}
export function load(file: string): unknown {
  return JSON.parse(readFileSync(new URL(file, root), "utf8"));
}
export function files(sub: string) {
  const dir = new URL(`${sub}/`, root);
  return existsSync(dir)
    ? readdirSync(dir)
        .filter((x) => x.endsWith(".json"))
        .sort()
    : [];
}
export function cache<T>(item: T, path: string) {
  const id = hash(item);
  put(`${path}/${id}.json`, item);
  return id;
}
