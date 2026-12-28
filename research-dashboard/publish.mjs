import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sensitive } from "../radar/pages.mjs";
import { safeUrl } from "./view.mjs";

const repo = fileURLToPath(new URL("../", import.meta.url));
const url = "https://github.com/Cloud9091/trading-agent-system.git";
export function check(html, denied = []) {
  if (
    !html.startsWith("<!doctype html>") ||
    !html.includes("data-round=") ||
    !html.endsWith("</html>") ||
    !html.includes('data-experiment="g16-discovery"')
  )
    throw Error("incomplete");
  const values = Object.entries(process.env)
    .filter(([k]) => /KEY|SECRET|PASSWORD|CREDENTIAL|TOKEN/i.test(k))
    .map(([, v]) => v);
  if (
    sensitive(html.replaceAll("%", "%25"), values) ||
    /expert_posts|expert_rounds|privateNames|시크릿|contact@|(?:[A-Za-z0-9_]{48,})|\b(?:localhost|127\.0\.0\.1)\b/i.test(
      html,
    )
  )
    throw Error("private data");
  for (const name of denied)
    if (name && html.toLowerCase().includes(name.toLowerCase())) throw Error("private name");
  for (const [, s] of html.matchAll(/href="([^"]+)"/g)) {
    if (s === "dashboard.html" || /^#[a-z0-9-]+(?:\/[0-9-]+)?$/.test(s)) continue;
    if (!safeUrl(s.replaceAll("&amp;", "&"))) throw Error("unsafe link");
  }
  if ((html.match(/<script[ >]/gi) || []).length !== 1) throw Error("unexpected script");
}
// Build an isolated Git tree from origin, never stage or push local work.
export function publish(html, denied = []) {
  check(html, denied);
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1" };
  const git = (args, input, idx) =>
    execFileSync("/usr/bin/git", args, {
      cwd: repo,
      input,
      env: idx ? { ...env, GIT_INDEX_FILE: idx } : env,
      encoding: "utf8",
      timeout: 60000,
      stdio: ["pipe", "pipe", "pipe"],
    }).trimEnd();
  if (git(["remote", "get-url", "origin"]) !== url || git(["remote", "get-url", "--push", "origin"]) !== url)
    throw Error("unexpected remote");
  const dir = mkdtempSync(join(tmpdir(), "research-page-")),
    idx = join(dir, "index"),
    file = "research.html";
  try {
    const blob = git(["hash-object", "-w", "--stdin"], html);
    for (let attempt = 0; attempt < 3; attempt++) {
      git([
        "fetch",
        "--no-tags",
        "--no-write-fetch-head",
        "origin",
        "refs/heads/main:refs/remotes/origin/main",
      ]);
      const base = git(["rev-parse", "origin/main"]);
      if (git(["ls-tree", "--name-only", base, "--", file])) {
        const prev = git(["show", base + ":" + file]);
        if (prev === html) return base;
        if (!prev.includes('data-experiment="g16-discovery"')) throw Error("unknown previous");
        for (const [, id] of prev.matchAll(/data-round="([^"]+)"/g))
          if (!html.includes('data-round="' + id + '"')) throw Error("lost round");
      }
      git(["read-tree", base], undefined, idx);
      git(["update-index", "--add", "--cacheinfo", "100644", blob, file], undefined, idx);
      const tree = git(["write-tree"], undefined, idx);
      if (git(["diff", "--name-only", base, tree]) !== file) throw Error("unexpected change");
      const commit = git(["commit-tree", tree, "-p", base, "-m", "Refresh public research dashboard"]);
      try {
        git(["push", "origin", commit + ":refs/heads/main"]);
        return commit;
      } catch {
        if (attempt === 2) throw Error("push failed");
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
