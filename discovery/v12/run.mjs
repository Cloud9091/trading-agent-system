// Deliberately no shell. Credentials remain with the configured read-only clients.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { settings } from "./settings.ts";

process.umask(0o077);
const args = process.argv.slice(2);
const cfg = settings(args);
for (const script of [
  "ideas",
  ...(cfg.alternatives ? ["alternatives"] : []),
  "collect",
  "investigate",
  "freeze",
  "recheck",
  "report",
]) {
  const job = spawnSync(
    process.execPath,
    [
      "--no-warnings",
      "--experimental-strip-types",
      fileURLToPath(new URL(`${script}.mjs`, import.meta.url)),
      ...args,
    ],
    { stdio: "inherit" },
  );
  if (job.status !== 0) throw Error(`${script} failed; inspect source and model receipts`);
}
