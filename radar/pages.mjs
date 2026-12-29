import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const url = "https://github.com/Cloud9091/trading-agent-system.git";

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
  return pushPage("sector-radar.html", html, checkSnapshot(html));
}
export function deployBriefing(html, secrets) {
  return pushPage("dashboard.html", html, checkBriefing(html, secrets));
}
export function checkBriefing(html, secrets = []) {
  const stamp = html.match(/<meta name="briefing-published" content="([^"]+)">/)?.[1];
  if (
    !stamp ||
    new Date(stamp).toISOString() !== stamp ||
    !html.includes("공개 시장 자료") ||
    !html.includes('id="risk"') ||
    !html.includes('id="idea"')
  )
    throw Error("Missing public briefing");
  if (sensitive(html, secrets)) throw Error("Potential private data in briefing");
  for (const [, url] of html.matchAll(/href="([^"]*)"/g)) {
    if (/^#[a-z]+$/.test(url)) continue;
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password || u.search || u.hash)
      throw Error("Unexpected link");
  }
  return stamp;
}
function pushPage(file, html, day) {
  const briefing = file === "dashboard.html";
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
  const previous =
    briefing && !git(["ls-tree", "--name-only", base, "--", file]) ? "" : git(["show", `${base}:${file}`]);
  if (briefing && previous) {
    const old = previous.match(/<meta name="briefing-published" content="([^"]+)">/)?.[1];
    if (!old || old > day) throw Error("Existing or newer dashboard");
  }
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
    const commit = git([
      "commit-tree",
      tree,
      "-p",
      base,
      "-m",
      (briefing ? "Refresh public investment briefing " : "Refresh public Sector Radar for ") + day,
    ]);
    git(["push", "origin", `${commit}:refs/heads/main`]);
    if (
      !briefing &&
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

// Headlines use these words too ("Secret study", "FDA authorization"), so they count only with a value attached.
const assigned = (() => {
  const quote = "(?:[\"']|&quot;|&#39;)";
  const key = "(?:password|passwd|credentials?|secret|authorization|로그인)[\\w-]*";
  return new RegExp(
    [
      `${key}${quote}?\\s*=\\s*\\S`,
      `${key}${quote}\\s*:`,
      `${key}\\s*:\\s*${quote}?(?:Basic\\s+)?(?=[^\\s<]*\\d)[^\\s<]{6,}`,
      "[a-z0-9][-_]secret[-_][a-z0-9]",
    ].join("|"),
    "i",
  );
})();
export function sensitive(html, secrets = []) {
  const forbidden =
    /(?:비공개|토큰|사용량|일일 예산|장부|file:\/\/|\/(?:Users|home|private|tmp|var|opt)\/|localhost|127\.0\.0\.1|[\w.+-]+@[\w.]+\.[a-z]+|(?:sk-|gh[pousr]_|github_pat_|Bearer |eyJ|AKIA|tauric[_-])[\w.-]{8,}|api[ _-]?key|access[ _-]?token|refresh[ _-]?token|private key|BEGIN [A-Z ]*KEY|\.sqlite|\.env\b|\.codex|\.tauric\/)/i;
  let decoded = html.replace(/&amp;/gi, "&");
  try {
    decoded = decodeURIComponent(decoded.replace(/%(?![0-9a-f]{2})/gi, "%25"));
  } catch {
    throw Error("Invalid public encoding");
  }
  return (
    forbidden.test(html) ||
    forbidden.test(decoded) ||
    assigned.test(decoded) ||
    secrets.some((s) => s && s.length >= 8 && (html.includes(s) || decoded.includes(s)))
  );
}
