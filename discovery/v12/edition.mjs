import { readFileSync } from "node:fs";
import { hash } from "../domain.ts";
import { read, root } from "./store.ts";
export function edition() {
  const key = readFileSync(new URL("CURRENT", root), "utf8").trim();
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error("invalid edition");
  const item = read(`runs/${key}.json`);
  if (hash(item) !== key) throw Error("changed snapshot");
  for (const r of item.receipts) {
    const cached = read(`models/${r.key}.json`);
    if (!cached || hash(cached.answer) !== r.digest) throw Error("model receipt mismatch");
  }
  for (const r of item.source.receipts) {
    const cached = read(`data/${r.key}.json`);
    if (!cached || hash(cached.data) !== r.digest) throw Error("source receipt mismatch");
  }
  return { key, item };
}
