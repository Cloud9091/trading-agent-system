import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { KEY_VARS, resolvePaths } from "../../../dist/config/index.js";
import { CATALOG } from "../../../dist/models/catalog.js";
import { execution, fixtureBase } from "./execution.mjs";

const hosts = { claude: "anthropic", gemini: "google" };

// Each scheduled job is a fresh process. Pin one selection for all calls in a comparison.
let selected;
export function selection() {
  selected ??= readSelection(
    fixtureBase ? process.env : { ...process.env, TRADINGAGENTS_HOME: execution.home },
  );
  return selected;
}

export function readSelection(env = process.env) {
  let file;
  try {
    file = JSON.parse(readFileSync(resolvePaths(env).config, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw Error("Invalid research config.json");
    file = {};
  }
  const { discovery: config = {} } = file ?? {};
  if (!config || typeof config !== "object" || Array.isArray(config))
    throw Error("Invalid discovery settings");
  const { provider = "codex" } = config;
  if (typeof provider !== "string" || (provider !== "codex" && !Object.hasOwn(hosts, provider)))
    throw Error("Unsupported discovery provider");
  const host = hosts[provider];
  const options = config.providers?.[provider] ?? {};
  const { command, model = host ? CATALOG[host][0].id : undefined } = options;
  if (options.enabled === false) throw Error("Disabled discovery provider");
  if (model !== undefined && (typeof model !== "string" || !/^[a-zA-Z0-9._-]+$/.test(model)))
    throw Error("Invalid discovery model");
  if (command !== undefined && (host || typeof command !== "string" || !isAbsolute(command)))
    throw Error("Invalid Codex command");
  const review = host ? undefined : env.TRADINGAGENTS_MODEL || file?.model;
  const experiment = host ? [provider, model] : [provider, model ?? "cli-default", review ?? null];
  return Object.freeze({
    provider,
    host,
    model,
    command,
    review,
    legacy: !host && !model,
    experiment: createHash("sha256").update(JSON.stringify(experiment)).digest("hex"),
  });
}

// SEC asks automated readers to identify themselves. The value comes from settings only;
// an absent or malformed value stays absent.
export function secIdentity(env = { ...process.env, TRADINGAGENTS_HOME: execution.home }) {
  try {
    const value = JSON.parse(readFileSync(resolvePaths(env).config, "utf8"))?.discovery?.sec?.userAgent;
    return typeof value === "string" && /^[\x20-\x7e]{3,200}$/.test(value.trim()) ? value.trim() : "";
  } catch {
    return "";
  }
}

// Pass only the selected provider's environment keys to the Node worker, never to Codex.
export function workerSettings(env = process.env) {
  const out = {};
  if (env.TRADINGAGENTS_HOME) out.TRADINGAGENTS_HOME = env.TRADINGAGENTS_HOME;
  const { host } = selection();
  for (const key of host ? KEY_VARS[host] : ["TRADINGAGENTS_MODEL"]) if (env[key]) out[key] = env[key];
  return out;
}

export function sameExperiment(receipt, current = selection()) {
  return receipt?.experiment
    ? receipt.experiment === current.experiment
    : current.legacy && (!receipt?.provider || ["codex", "chatgpt"].includes(receipt.provider));
}
