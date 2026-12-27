import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { root } from "../store.mjs";

// Chrome owns its local session. Never read another profile or export credentials.
const profile = fileURLToPath(new URL("experts/x-chrome/", root));
export const accountMenu =
  '[data-testid="SideNav_AccountSwitcher_Button"], a[data-testid="AppTabBar_Home_Link"]';

import { execution } from "../runtime/execution.mjs";
export async function openXProfile() {
  if (!execution.collectPrivate) throw Error("No private profiles in this development copy");
  mkdirSync(profile, { recursive: true, mode: 0o700 });
  return chromium.launchPersistentContext(profile, {
    channel: "chrome",
    headless: true,
    // Use the native browser's normal credential store for this profile.
    ignoreDefaultArgs: ["--use-mock-keychain", "--password-store=basic"],
    acceptDownloads: false,
    locale: "ko-KR",
    viewport: { width: 1260, height: 960 },
    timeout: 20000,
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077);
  mkdirSync(profile, { recursive: true, mode: 0o700 });
  // Sign-in must happen in a normal browser with no automation connection.
  console.log("X 홈이 표시되면 이 전용 Chrome에서 ⌘Q를 눌러 종료하세요.");
  execFileSync("/usr/bin/open", [
    "-n",
    "-W",
    "-a",
    "Google Chrome",
    "--args",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--new-window",
    "https://x.com/i/flow/login",
  ]);
}
