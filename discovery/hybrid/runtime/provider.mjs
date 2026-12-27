import { execution } from "./execution.mjs";
import { loadSettings } from "../../../dist/config/index.js";
import { invoke as codex } from "./codex.mjs";
import { selection } from "./config.mjs";
import { hosted } from "./hosted.mjs";

let route;
// Resolve credentials only on a cache miss, before reserving a paid call.
export async function prepare() {
  const { provider, host, model } = selection();
  if (!host) return;
  route ??= loadSettings(process.env, { flags: { model: `${host}/${model}` } });
  const settings = await route;
  if (settings.model?.provider !== host) throw Error(`${provider} authentication`);
  return settings.model.apiKey;
}

export async function invoke(prompt, schema, options = {}) {
  if (!execution.allowNetwork) throw Error("offline shadow");
  const config = selection();
  const { provider, host, model, experiment } = config;
  const result = host
    ? await hosted(config, await prepare(), prompt, schema, options)
    : await codex(prompt, schema, { ...options, command: config.command, model });
  return {
    answer: result.answer,
    receipt: { provider, model: model ?? "cli-default", experiment, ...result.receipt },
  };
}
