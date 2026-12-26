import { readFileSync } from "node:fs";
import { hash, peers } from "./domain.ts";
import type { Research } from "./engine.ts";
import { seal, type Tape } from "./market.ts";
export const parent = new URL("../evaluation/g1/", import.meta.url);
export const id = readFileSync(new URL("CURRENT", parent), "utf8").trim();
if (!/^[0-9a-f]{64}$/.test(id)) throw Error("bad manifest");
export const dir = new URL(`${id}/`, parent);
const raw = readFileSync(new URL("watch.json", dir), "utf8");
if (hash(raw) !== id) throw Error("watch was edited");
export const { research, policy, gaps, audit } = JSON.parse(raw) as {
  audit: string[];
  research: Research;
  policy: {
    windows: number[];
    market: { through: string; hash: string; days: string[] };
    peers: string[];
    code: string;
    news: string;
    cohort: string;
  };
  gaps: string[];
};
export const tape: Tape = JSON.parse(readFileSync(new URL("tape.json", dir), "utf8"));
if (
  hash(seal(tape, policy.market.through)) !== hash(policy.market) ||
  hash(policy.peers) !== hash(peers) ||
  Object.keys(tape).some((k) => k > policy.market.through)
)
  throw Error("wrong tape or cohort");
