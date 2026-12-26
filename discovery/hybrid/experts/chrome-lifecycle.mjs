import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

// A close acknowledgement alone doesn't mean Chrome or its renderers exited.
async function bounded(action, ms) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(action),
      new Promise((resolve) => {
        timer = setTimeout(resolve, ms);
      }),
    ]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

function leader(pid) {
  const { status, stdout } = spawnSync(
    "/bin/ps",
    ["-p", String(pid), "-o", "pid=,ppid=,pgid=,lstart=,comm="],
    { encoding: "utf8", timeout: 500 },
  );
  if (status === 1 && !stdout?.trim()) return null;
  const row = stdout?.trim();
  const [id, parent, group] = row?.split(/\s+/) ?? [];
  if (
    status !== 0 ||
    +id !== pid ||
    +parent !== process.pid ||
    +group !== pid ||
    !row.endsWith("/Google Chrome")
  )
    return false;
  return row;
}

// Playwright creates a separate POSIX process group per launch. Identify it
// over that browser's own pipe, then verify parent, group leader and start time.
export async function ownedGroup(browser) {
  if (!browser || process.platform !== "darwin") return;
  return bounded(async () => {
    const cdp = await browser.newBrowserCDPSession();
    try {
      const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
      const pid = processInfo.find((p) => p.type === "browser")?.id;
      if (!Number.isSafeInteger(pid) || pid <= 1) return;
      const original = leader(pid);
      if (!original) return;
      function alive() {
        try {
          process.kill(-pid, 0);
          return true;
        } catch (err) {
          return err.code !== "ESRCH";
        }
      }
      return {
        pid,
        alive,
        signal(signal) {
          if (!alive()) return;
          const current = leader(pid);
          // A missing leader can leave helper processes in the same group.
          // Never signal a replacement leader or an unverified process.
          if (current !== null && current !== original) return;
          try {
            process.kill(-pid, signal);
          } catch {
            // The exit check, not the signal, determines success.
          }
        },
      };
    } finally {
      await cdp.detach();
    }
  }, 1500);
}

export async function closeTab(page, context, timeout = 700) {
  if (!page) return true;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ack = await bounded(async () => {
      await page.close({ runBeforeUnload: false });
      return true;
    }, timeout);
    if ((page.isClosed?.() ?? ack) && !context?.pages?.().includes(page)) return true;
  }
  return false;
}

async function waitForExit(group, end) {
  while (group.alive()) {
    const left = end - performance.now();
    if (left <= 0) return false;
    await sleep(Math.min(50, left));
  }
  return true;
}

export async function closeChrome(resource, group, { grace = 5000, escalation = 1500 } = {}) {
  const start = performance.now();
  // Check the OS in parallel with the close request. Playwright may keep
  // waiting on a pipe even after the entire Chrome group has disappeared.
  const request = Promise.resolve()
    .then(() => resource.close())
    .then(
      () => true,
      () => false,
    );
  if (!group) {
    const ack = await bounded(() => request, grace);
    return { exit: ack ? "unverified" : "failed", verified: false };
  }
  let exit = "normal";
  let verified = await waitForExit(group, start + grace);
  for (const signal of ["SIGTERM", "SIGKILL"]) {
    if (verified) break;
    exit = signal;
    group.signal(signal);
    verified = await waitForExit(group, performance.now() + escalation);
  }
  return { exit: verified ? exit : "failed", verified };
}
