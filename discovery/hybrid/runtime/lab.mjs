import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { KEY_VARS, loadSettings } from "../../../dist/config/index.js";
import { readSelection } from "./config.mjs";
import { folder as base, localDir, workspace } from "./paths.mjs";

process.umask(0o077);
const replica = process.argv[2]?.startsWith("--replica-");
const next = replica || process.argv[2]?.startsWith("--next-");
const folder = next ? new URL(replica ? "replica/" : "next/", base) : base;
const scanOnly = process.argv[2] === "--next-scan";
const mode = scanOnly ? "online" : process.argv[2]?.slice(replica ? 10 : next ? 7 : 2);
if (
  process.argv.length !== 3 ||
  !process.argv[2].startsWith("--") ||
  !["online", "observed", "replay", "coverage"].includes(mode)
)
  throw Error(
    "lab.mjs --[next-|replica-]online | --[next-|replica-]observed | --[next-|replica-]replay | --coverage",
  );
const cwd = fileURLToPath(workspace);
localDir(folder);
const HOME = localDir(new URL("home/", folder)),
  TMPDIR = localDir(new URL("tmp/", folder));
const records = localDir(new URL("records/", folder));
const inputs = localDir(new URL("inputs/", folder));
const env = {
  HOME,
  TRADINGAGENTS_HOME: HOME,
  TMPDIR,
  LANG: "en_US.UTF-8",
  PATH: "/opt/homebrew/bin:/usr/bin:/bin",
  DISCOVERY_LAB: mode,
  ...(scanOnly ? { SCAN_ONLY: "1" } : {}),
  ...(next ? { DISCOVERY_EXPERIMENT: replica ? "replica" : "next" } : {}),
};
const config = join(HOME, "config.json");
if (existsSync(config) && JSON.parse(readFileSync(config)).discovery?.providers?.codex?.command)
  throw Error("No custom executables in lab");
const choice = readSelection(env);
const flags = [
  "--no-warnings",
  "--experimental-strip-types",
  "--permission",
  ...["dist", "discovery", "radar", "specs", "package.json", "node_modules", "../../../node_modules"].map(
    (p) => "--allow-fs-read=" + resolve(cwd, p),
  ),
  ...[inputs, HOME, records, TMPDIR].map((p) => "--allow-fs-read=" + p),
  ...[records, TMPDIR].map((p) => "--allow-fs-write=" + p),
];
if (mode === "online") {
  // Use the configured read-only market data client and only the selected model.
  const s = await loadSettings(process.env);
  if (s.tauricKey) env.TAURIC_API_KEY = s.tauricKey;
  if (choice.host) {
    for (const key of KEY_VARS[choice.host]) if (process.env[key]) env[key] = process.env[key];
  } else env.DISCOVERY_CLI_HOME = process.env.CODEX_HOME || join(homedir(), ".codex");
  flags.push("--allow-child-process");
  const native =
    "/opt/homebrew/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex";
  if (!choice.host && existsSync(native)) env.DISCOVERY_NATIVE = native;
}
const run = spawnSync(
  process.execPath,
  [
    ...flags,
    "--import",
    "./discovery/hybrid/runtime/isolated.mjs",
    "discovery/hybrid/trial.mjs",
    "discovery",
  ],
  { cwd, env, stdio: "inherit", timeout: 900000 },
);
process.exitCode = run.status ?? 1;
