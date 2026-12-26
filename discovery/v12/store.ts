import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { hash } from "../domain.ts";
export const root = new URL("../../evaluation/g12/", import.meta.url);
export function save(file: string, value: unknown) {
  const path = new URL(file, root);
  mkdirSync(new URL(".", path), { recursive: true, mode: 0o700 });
  const data = JSON.stringify(value);
  if (existsSync(path)) {
    if (readFileSync(path, "utf8") !== data) throw Error("immutable record");
    return;
  }
  writeFileSync(path, data, { flag: "wx", mode: 0o600 });
}
export function read(file: string): unknown {
  const path = new URL(file, root);
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
}
export function entries(dir: string) {
  const path = new URL(`${dir}/`, root);
  return existsSync(path)
    ? readdirSync(path)
        .filter((f) => f.endsWith(".json"))
        .sort()
        .map((f) => read(`${dir}/${f}`))
    : [];
}
export function remember(dir: string, item: unknown) {
  const key = hash(item);
  save(`${dir}/${key}.json`, item);
  return key;
}
