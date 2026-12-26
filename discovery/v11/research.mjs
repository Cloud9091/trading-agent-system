import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { loadSettings, resolvePaths } from "../../dist/config/index.js";
import { providerOf } from "../../dist/models/providers.js";
import { hash } from "../domain.ts";
import { gather } from "./inputs.ts";
import { load, put, root } from "./io.ts";
import { critique, hypothesis, prompt, requestId, scenarioId, scenarioPrompt, scenarios } from "./types.ts";

process.umask(0o077);
const { obs } = gather();
const config = await loadSettings(process.env, { paths: resolvePaths() });
if (config.model?.provider !== "chatgpt") throw Error("Requires configured ChatGPT");
const client = providerOf(config.model).client({
  chatgptAuthPath: resolvePaths().chatgptAuth,
  secrets: config.keys,
});
const pilot = process.argv.includes("--pilot"),
  online = process.argv.includes("--online");
mkdirSync(root, { recursive: true });
const journal = new URL(`usage-${new Date().toISOString().slice(0, 10)}.jsonl`, root);
let used = 0,
  calls = 0,
  errors = 0;
const reserved = new Map();
if (existsSync(journal))
  for (const line of readFileSync(journal, "utf8").trim().split("\n").filter(Boolean)) {
    const { key, cost } = JSON.parse(line);
    reserved.set(key, cost);
  }
used = [...reserved.values()].reduce((a, b) => a + b, 0);
function log(key, cost) {
  appendFileSync(journal, `${JSON.stringify({ key, cost })}\n`, { mode: 0o600 });
}
const pool = new Map();
async function ask(x, idea, conditional = false) {
  const { system, text } = conditional ? scenarioPrompt(x, idea) : prompt(x, idea);
  const schema = conditional ? scenarios : idea ? critique : hypothesis;
  const key = conditional ? scenarioId(client.model, x, idea) : requestId(client.model, x, idea);
  const file = `models/${key}.json`;
  if (existsSync(new URL(file, root))) return schema.parse(load(file).answer);
  if (pool.has(key)) return pool.get(key);
  if (!online || used + 2200 > 120000 || calls >= 136 || errors >= 4) throw Error("NO_BUDGET_OR_CACHE");
  const token = hash([key, Date.now()]);
  log(token, 2200);
  used += 2200;
  calls++;
  const job = (async () => {
    let body = "",
      usage;
    const start = Date.now();
    for await (const e of client.stream(
      {
        system,
        messages: [{ role: "user", text }],
        sampling: { thinking: false },
        tools: [],
        toolChoice: "none",
      },
      AbortSignal.timeout(55000),
    )) {
      if (e.type === "text") body += e.text;
      if (e.type === "error") throw Error(e.error.kind);
      if (e.type === "finish" && e.reason === "stop") usage = e.usage;
    }
    if (!usage) throw Error("incomplete");
    const cost = usage.inputTokens + usage.outputTokens;
    if (Number.isSafeInteger(cost)) {
      used += cost - 2200;
      log(token, cost);
    }
    const answer = schema.parse(JSON.parse(body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1)));
    put(file, {
      key,
      role: conditional ? "scenario" : idea ? "critique" : "hypothesis",
      answer,
      usage,
      model: client.model,
      created: Date.now(),
      ms: Date.now() - start,
    });
    return answer;
  })();
  pool.set(key, job);
  return job;
}
const seen = new Set();
const allowed = obs.filter((x) => {
  if (x.rights !== "derived" || x.supersedes || seen.has(x.origin) || seen.has(`digest:${x.digest}`))
    return false;
  seen.add(x.origin);
  seen.add(`digest:${x.digest}`);
  return true;
});
const batch = pilot ? allowed.slice(0, 1) : allowed;
let done = 0;
async function worker() {
  for (;;) {
    const x = batch.shift();
    if (!x) return;
    try {
      const idea = await ask(x);
      await ask(x, idea);
      await ask(x, idea, true);
      done++;
      if (done % 10 === 0) console.log({ done, calls, used });
    } catch (err) {
      errors++;
      if (errors <= 5)
        console.log(
          x.id,
          err.name === "ZodError"
            ? err.issues.map((i) => i.path)
            : err.name === "SyntaxError"
              ? "invalid JSON"
              : err.message.slice(0, 50),
        );
    }
  }
}
await Promise.all(Array.from({ length: 3 }, worker));
console.log({ model: client.model, done, calls, errors, used });
if (errors) process.exitCode = 1;
