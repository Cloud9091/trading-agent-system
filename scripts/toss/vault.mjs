import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readToss, TossError } from "./read.mjs";

export function vault(action, value) {
  const script = fileURLToPath(new URL("./keychain.swift", import.meta.url));
  const result = spawnSync("/usr/bin/swift", [script, action], {
    timeout: action === "setup" ? undefined : 10000,
    stdio: action === "setup" ? "inherit" : ["pipe", "ignore", "inherit", "pipe"],
    input: value ? JSON.stringify(value) : undefined,
  });
  if (result.status !== 0) throw new TossError("Mac 키체인 작업에 실패했습니다.");
  if (result.output?.[3]?.length) return JSON.parse(result.output[3].toString());
}

// One short-lived batch, never cache credentials. Re-read under the renewal lock.
export function batchReader() {
  let token;
  function cached(action, value, refresh = false) {
    if (action === "token" && token && !refresh) return token;
    const result = vault(action, value);
    if (action === "token") token = result;
    if (action === "save-token") token = value;
    return result;
  }
  return (...args) => readToss(args, cached);
}

// Dedicated one-shot replay capability. No credentials, refresh, or account routes.
export function cachedMarketReader(accessor = vault, send = fetch) {
  let token;
  const cached = (action) => {
    if (action !== "token") throw new TossError("market data only");
    token ??= accessor("token");
    return token;
  };
  return (...args) => readToss(args, cached, send, Date.now, true);
}
