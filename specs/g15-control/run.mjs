import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { args, cli, environment } from "../../discovery/hybrid/runtime/codex.mjs";

process.umask(0o077);
process.chdir(new URL(".", import.meta.url).pathname);
const sha = (x) => createHash("sha256").update(x).digest("hex");
const hash = (f) => sha(readFileSync(f));
assert.equal(hash("schema.mjs"), "800a5709fc91af01fdcad18f9ff273405c0d5cd74b4e0509f109cc0a6396987e");
const { response } = await import("./schema.mjs");
const phase = process.argv[2];
assert(["fake", "ab", "c"].includes(phase));
const c = phase === "c",
  fake = phase === "fake";
const input = readFileSync(c ? "inputs-c.json" : "inputs-ab.json");
assert.equal(
  sha(input),
  c ? process.argv[3] : "997d9b36d095854a7ff40b8ddf5e34d753e8317f8c409265a5d29c42dcdd7217",
);
const rows = JSON.parse(input);
assert(c ? rows.length > 0 && rows.length <= 6 : rows.length === 12);
assert.equal(new Set(rows.map((x) => x.id)).size, rows.length);
for (const x of rows)
  assert(
    x.prompt &&
      x.id === x.pack + "-" + x.condition &&
      (c ? x.condition === "C" : ["A", "B"].includes(x.condition)),
  );
const model = "gpt-6.2-sol",
  argv = args(false, model, "low");
argv.splice(argv.indexOf("exec") + 1, 0, "--skip-git-repo-check");
const schema = z.toJSONSchema(response);
delete schema.$schema;
const order = [1, 2].map((round) =>
  rows
    .map((x) => ({ ...x, round }))
    .sort((a, b) => sha("20261228/" + round + a.id).localeCompare(sha("20261228/" + round + b.id))),
);
function decode(stdout, err, stderr) {
  let usage = null,
    raw = "",
    searches = 0,
    tool = false,
    failed = false,
    info = stderr,
    invalid = false;
  for (const line of stdout.split("\n").filter(Boolean)) {
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      invalid = true;
      continue;
    }
    if (e.type === "turn.completed") usage = e.usage;
    if (e.type === "turn.failed") failed = true;
    if (["error", "turn.failed"].includes(e.type)) info += " " + (e.error?.message ?? e.message ?? "");
    const t = e.item?.type;
    if (t === "agent_message" && e.type === "item.completed") raw = e.item.text;
    if (t === "web_search") searches++;
    if (t && !["agent_message", "reasoning", "todo_list", "plan", "error"].includes(t)) tool = true;
  }
  let status = "ok",
    answer = null;
  if (tool) status = "invalid-tool";
  else if (err?.killed) status = "timeout";
  else if (failed || err || !raw) {
    status = /authentication|not logged|login required|sign in|401|quota|usage limit|rate limit|429/i.test(
      info,
    )
      ? "stop"
      : !raw && !usage && /connection|network|stream disconnected|ECONN|dns error/i.test(info)
        ? "connection"
        : "failed";
  } else
    try {
      assert(!invalid);
      answer = JSON.parse(raw);
      response.parse(answer);
    } catch {
      status = "format";
      answer = null;
    }
  return { status, usage, searches, answer, raw };
}
async function call(prompt) {
  const cwd = mkdtempSync(join(tmpdir(), "control-"));
  try {
    writeFileSync(join(cwd, "answer.schema.json"), JSON.stringify(schema));
    return await new Promise((resolve) => {
      const child = execFile(
        cli,
        argv,
        { cwd, env: environment(), timeout: 600000, killSignal: "SIGKILL", maxBuffer: 16000000 },
        (e, out, s) => resolve(decode(out, e, s)),
      );
      child.stdin.on("error", () => {});
      child.stdin.end(prompt);
    });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
const dummy =
  JSON.stringify({
    type: "item.completed",
    item: { type: "agent_message", text: JSON.stringify({ changes: [], ideas: [], abstain: "demo" }) },
  }) +
  "\n" +
  JSON.stringify({ type: "turn.completed", usage: { input_tokens: 10, output_tokens: 2 } });
assert.equal(decode(dummy, null, "").status, "ok");
assert.equal(decode(dummy.replace("changes", "bad"), null, "").status, "format");
assert.equal(decode(dummy + '\n{"item":{"type":"web_search"}}', null, "").status, "invalid-tool");
assert.equal(decode("", {}, "connection lost").status, "connection");
assert.equal(decode("", {}, "401").status, "stop");
const dir = "out/" + phase;
mkdirSync("out", { recursive: true });
mkdirSync(dir);
function save(name, data) {
  const f = dir + "/" + name + ".json";
  writeFileSync(f, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
  return hash(f);
}
save("protocol", {
  argv,
  input: sha(input),
  runner: hash("run.mjs"),
  schema: hash("schema.mjs"),
  order: order.map((o) => o.map((x) => x.id)),
});
const log = [],
  blind = [],
  key = [],
  start = Date.now();
for (const batch of order) {
  let halt = false;
  async function worker() {
    while (batch.length && !halt) {
      const { id, condition, round, pack, prompt } = batch.shift();
      for (let attempt = 1; attempt <= 2; attempt++) {
        const before = Date.now();
        const r = fake ? decode(dummy, null, "") : await call(prompt);
        const record = {
          id,
          condition,
          round,
          attempt,
          start: new Date(before).toISOString(),
          ms: Date.now() - before,
          prompt: sha(prompt),
          ...r,
        };
        const file = id + "-" + round + "-" + attempt;
        const digest = save(file, record);
        log.push(record);
        console.log(log.length, r.status, record.ms);
        if (r.status === "stop") {
          halt = true;
          return;
        }
        if (r.status === "connection" && attempt === 1 && !halt) continue;
        const code = randomUUID().slice(0, 12);
        blind.push({ code, pack, response: r.answer });
        key.push({ code, id, condition, round, file, digest, status: r.status });
        break;
      }
    }
  }
  await Promise.all([worker(), worker()]);
  assert(!halt, "authentication or quota");
}
function stats(a) {
  const sum = (f) => a.reduce((v, x) => v + f(x), 0);
  return {
    calls: a.length,
    input: sum((x) => x.usage?.input_tokens ?? 0),
    output: sum((x) => x.usage?.output_tokens ?? 0),
    missing: sum((x) => !x.usage),
    ms: sum((x) => x.ms),
    failures: sum((x) => x.status !== "ok"),
    retries: sum((x) => x.attempt > 1),
    searches: sum((x) => x.searches),
  };
}
const total = { ...stats(log), wallMs: Date.now() - start };
assert.equal(new Set(blind.map((x) => x.code)).size, 2 * rows.length);
const by = Object.fromEntries(
  [...new Set(rows.map((x) => x.condition))].map((k) => [k, stats(log.filter((x) => x.condition === k))]),
);
console.log(
  total,
  save(
    "blind",
    blind.sort((a, b) => a.code.localeCompare(b.code)),
  ),
  save("key", { total, by, key }),
);
