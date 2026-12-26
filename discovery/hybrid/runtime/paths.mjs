import { mkdirSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
export const lab = process.env.DISCOVERY_LAB;
if (lab && !["online", "replay", "observed", "test", "coverage"].includes(lab))
  throw Error("invalid lab mode");
export const workspace = new URL("../../../", import.meta.url);
export const measured = !!lab && ["next", "replica"].includes(process.env.DISCOVERY_EXPERIMENT);
export const folder = new URL(
  measured ? "evaluation/d2/" + process.env.DISCOVERY_EXPERIMENT + "/" : "evaluation/d2/",
  workspace,
);
export const rootURL = lab ? new URL("records/", folder) : new URL("evaluation/g13/", workspace);
export const radarURL = lab ? new URL("inputs/radar.db", folder) : new URL("radar/state/radar.db", workspace);
export function localDir(url) {
  const path = fileURLToPath(url);
  mkdirSync(path, { recursive: true, mode: 0o700 });
  if (realpathSync(path) + "/" !== path) throw Error("lab path redirected");
  return path;
}
export function denyLive(action) {
  if (lab) throw Error("disabled in discovery lab: " + action);
}
