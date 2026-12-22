import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const url = "https://github.com/Cloud9091/trading-agent-system.git";
const file = "sector-radar.html";
export function checkSnapshot(html) {
  const marker = "window.radarData=";
  const start = html.indexOf(marker);
  if (start < 0) throw Error("No dashboard");
  const data = JSON.parse(html.slice(start + marker.length, html.indexOf(";\n", start)));
  if (
    data.id !== "rotation" ||
    !data.flow ||
    data.rotation?.rows.filter((r) => r.group === "sector").length !== 11 ||
    !data.v2?.calls?.length ||
    data.v2.ledger ||
    data.shadow?.call ||
    data.weekly ||
    !html.includes("showRadar(window.radarData)")
  )
    throw Error("Incomplete or local dashboard");
  if (
    /\/Users\/|[\w.+-]+@[\w.]+\.[a-z]+|(?:sk-|gh[pousr]_|github_pat_|Bearer |eyJ)[\w.-]{10,}|api[_-]?key|access_token|refresh_token|password|private key|"(?:ledger|ops-start|ops-end|credentials|secrets)"\s*:/i.test(
      html,
    )
  )
    throw Error("Potential private data in dashboard");
  return data.date;
}
export function deploy(html) {
  const day = checkSnapshot(html);
  const env = {
    ...process.env,
    PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin",
    GIT_TERMINAL_PROMPT: "0",
    GH_PROMPT_DISABLED: "1",
  };
  const git = (args, input, index) =>
    execFileSync("git", args, {
      cwd: root,
      env: index ? { ...env, GIT_INDEX_FILE: index } : env,
      encoding: "utf8",
      timeout: 60000,
      maxBuffer: 32 * 1024 * 1024,
      input,
    }).trimEnd();
  if (git(["remote", "get-url", "origin"]) !== url || git(["remote", "get-url", "--push", "origin"]) !== url)
    throw Error("Unexpected Pages remote");
  git(["fetch", "--no-tags", "origin", "refs/heads/main:refs/remotes/origin/main"]);
  const base = git(["rev-parse", "refs/remotes/origin/main"]);
  const previous = git(["show", base + ":" + file]);
  const normalize = (s) => s.trimEnd().replace(/"created":"[^"]+"/, '"created":""');
  if (normalize(previous) === normalize(html)) return "unchanged";
  if (previous.match(/window\.radarData=\{"id":"rotation","date":"([\d-]+)"/)?.[1] > day)
    throw Error("Older snapshot");
  // Never publish the working tree, local commits or the user's staging area.
  const dir = mkdtempSync(join(tmpdir(), "radar-pages-"));
  try {
    const index = join(dir, "index");
    const blob = git(["hash-object", "-w", "--stdin"], html);
    git(["read-tree", base], undefined, index);
    git(["update-index", "--add", "--cacheinfo", "100644", blob, file], undefined, index);
    const tree = git(["write-tree"], undefined, index);
    if (git(["diff", "--name-only", base, tree]) !== file) throw Error("Unexpected Pages diff");
    const commit = git(["commit-tree", tree, "-p", base, "-m", "Refresh public Sector Radar for " + day]);
    git(["push", "origin", commit + ":refs/heads/main"]);
    if (
      git(["rev-parse", "HEAD"]) === base &&
      git(["branch", "--show-current"]) === "main" &&
      !git(["status", "--porcelain"])
    ) {
      git(["merge", "--ff-only", commit]);
    }
    return commit;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
