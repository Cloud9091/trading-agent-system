import { fileURLToPath } from "node:url";
import { realpathSync, existsSync, lstatSync } from "node:fs";
import { dirname, resolve, relative, isAbsolute } from "node:path";

export const fixtureBase = process.env.NODE_TEST_CONTEXT ? realpathSync(process.env.TMPDIR || "/tmp") : null;
export function resolveExecution(mode = "compatible", options = {}) {
  const discovery = options.discovery ?? "off";
  if (
    !["off", "catalog", "observe", "both"].includes(discovery) ||
    (mode === "compatible" && discovery !== "off")
  )
    throw Error("development discovery mode");
  const enabled = discovery !== "off";
  if (!["compatible", "shadow", "test"].includes(mode)) throw Error("Unknown G1.5 mode");
  const root = new URL(
    "../../../evaluation/g15/" + (enabled ? "l2-" + discovery + "-" : "") + mode + "/",
    import.meta.url,
  );
  return Object.freeze({
    mode,
    root,
    home: fileURLToPath(new URL("config/", root)),
    schema: mode === "compatible" ? 4 : enabled ? 8 : 7,
    discovery,
    catalog: discovery === "catalog" || discovery === "both",
    roles: mode !== "compatible",
    allowNetwork: mode !== "shadow",
    install: false,
    publish: false,
    collectPrivate: false,
    orders: false,
  });
}
export const execution = resolveExecution(process.env.G15_MODE, { discovery: process.env.G15_DISCOVERY });
export function isolate() {
  checkDatabase(execution.home);
  process.env.TRADINGAGENTS_HOME = execution.home;
  if (!execution.allowNetwork && process.argv.includes("--online")) throw Error("Offline comparison only");
  if (process.env.TRADING_PILOT_JOB) throw Error("No system jobs in development");
}
export function localPath(name) {
  const out = new URL(name, execution.root);
  if (!out.href.startsWith(execution.root.href)) throw Error("nonlocal state path");
  checkDatabase(out);
  return out;
}
export function checkDatabase(file) {
  if (file === ":memory:") return;
  const path = resolve(file instanceof URL ? fileURLToPath(file) : file);
  let existing = path;
  while (!existsSync(existing)) {
    if (lstatSync(existing, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error("redirected path");
    existing = dirname(existing);
  }
  const real = resolve(realpathSync(existing), relative(existing, path));
  const allowed = [fileURLToPath(new URL("../../../evaluation/g15/", import.meta.url))];
  // Temporary fixture files are allowed by the test runner only.
  if (fixtureBase) allowed.push(fixtureBase);
  if (
    !allowed.some((base) => {
      const rel = relative(base, real);
      return rel && !rel.startsWith("..") && !isAbsolute(rel);
    })
  )
    throw Error("external database denied");
}
