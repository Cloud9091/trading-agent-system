import { execFileSync, spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { home } from "./db.mjs";

// The temporary ten-session trial beside G1.3. Remove this file and its job when the trial ends.
export const sessions =
  "2026-12-29 2026-12-30 2026-12-31 2027-01-04 2027-01-05 2027-01-06 2027-01-07 2027-01-08 2027-01-11 2027-01-12".split(
    " ",
  );
// One earlier morning proves the job end to end. It is not one of the ten.
export const rehearsal = "2026-12-28";
const mornings = [rehearsal, ...sessions];
const label = "local.tradingagents.g16.trial";
const plist = `${process.env.HOME}/Library/LaunchAgents/${label}.plist`;
const ledger = new URL("trial.jsonl", home);
const repo = fileURLToPath(new URL("../../", import.meta.url));
const morning = (session) => new Date(Date.parse(`${session}T07:30:00+09:00`) + 86400000);

// The session to run now: from 07:30 in Seoul the next morning, while G1.3 is not researching. A Mac that
// wakes later than 21:00 misses that day, because the next session is about to open.
export function due(now, done = []) {
  const s = mornings.findLast((x) => morning(x) <= now);
  return s && now - morning(s) < 13.5 * 3600000 && !done.includes(s) ? s : null;
}
export const calendar = () =>
  mornings.map((s) => {
    const kst = new Date(morning(s).getTime() + 9 * 3600000);
    return { Month: kst.getUTCMonth() + 1, Day: kst.getUTCDate(), Hour: 7, Minute: 30 };
  });

// Codex's own reading of the shared weekly allowance. It costs no tokens.
function allowance() {
  return new Promise((resolve) => {
    const child = spawn("/opt/homebrew/bin/codex", ["app-server"], { stdio: ["pipe", "pipe", "ignore"] });
    const end = (x) => {
      clearTimeout(timer);
      child.kill();
      resolve(x);
    };
    const timer = setTimeout(end, 20000, null);
    child.on("error", () => end(null));
    child.stdin.on("error", () => {});
    const send = (x) => child.stdin.write(`${JSON.stringify(x)}\n`);
    createInterface({ input: child.stdout }).on("line", (line) => {
      const m = JSON.parse(line);
      if (m.id === 1) {
        send({ method: "initialized" });
        send({ id: 2, method: "account/rateLimits/read" });
      }
      if (m.id === 2) end(m.result?.rateLimits?.primary?.usedPercent ?? null);
    });
    send({
      id: 1,
      method: "initialize",
      params: { clientInfo: { name: "trading-agents", version: "1.6" } },
    });
  });
}
const git = (...args) => execFileSync("/usr/bin/git", args, { cwd: repo, encoding: "utf8" }).trim();
const past = () =>
  existsSync(ledger)
    ? readFileSync(ledger, "utf8")
        .trim()
        .split("\n")
        .map((x) => JSON.parse(x))
    : [];

async function run() {
  const now = new Date();
  const session = due(
    now,
    past().map((x) => x.session),
  );
  if (session) {
    const used = await allowance();
    const line = {
      session,
      ...(session === rehearsal && { rehearsal: true }),
      round: now.toISOString(),
      used,
      code: git("rev-parse", "HEAD:discovery/daily"),
      edited: git("status", "--short", "--", "discovery/daily") !== "",
    };
    // G1.3 shares the allowance and comes first.
    if (used >= 85) line.state = "한도 보호로 건너뜀";
    else {
      const args = ["-i", process.execPath, "--no-warnings", "--experimental-strip-types"];
      const child = spawnSync(
        "/usr/bin/caffeinate",
        [...args, fileURLToPath(new URL("run.mjs", import.meta.url)), "trial", line.round],
        { cwd: repo, stdio: "inherit", timeout: 2 * 3600000 },
      );
      line.state = child.status === 0 ? "완료" : "실패";
      line.after = await allowance();
    }
    line.finished = new Date().toISOString();
    appendFileSync(ledger, `${JSON.stringify(line)}\n`, { mode: 0o600 });
    console.log(JSON.stringify(line));
  } else console.log(now.toISOString(), "실행할 거래일 없음");
  if (now >= morning(sessions.at(-1)) && process.env.G16_JOB === label) remove();
}
function install() {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const job = {
    Label: label,
    ProgramArguments: [
      "/opt/homebrew/bin/node",
      "--no-warnings",
      "--experimental-strip-types",
      fileURLToPath(import.meta.url),
      "run",
    ],
    WorkingDirectory: repo,
    EnvironmentVariables: { PATH: "/opt/homebrew/bin:/usr/bin:/bin", G16_JOB: label },
    StartCalendarInterval: calendar(),
    StandardOutPath: fileURLToPath(new URL("trial.log", home)),
    StandardErrorPath: fileURLToPath(new URL("trial.log", home)),
  };
  writeFileSync(plist, JSON.stringify(job), { mode: 0o600 });
  execFileSync("/usr/bin/plutil", ["-convert", "xml1", plist]);
  execFileSync("/bin/launchctl", ["bootstrap", `gui/${process.getuid()}`, plist]);
}
function remove() {
  rmSync(plist, { force: true });
  spawnSync("/bin/launchctl", ["bootout", `gui/${process.getuid()}/${label}`]);
}

const command = { run, install, remove, status: () => console.table(past()) }[process.argv[2]];
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!command) throw Error("schedule.mjs run | install | remove | status");
  process.umask(0o077);
  await command();
}
