import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { context, journal } from "./memory/journal.mjs";
import { askJson } from "./review.mjs";
import { args, environment } from "./runtime/codex.mjs";
import { readSelection, sameExperiment, selection, workerSettings } from "./runtime/config.mjs";
import { hosted } from "./runtime/hosted.mjs";
import { invoke } from "./runtime/provider.mjs";
import { hash, keep, memo, root } from "./store.mjs";

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), "ta-config-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return {
    home,
    read: () => readSelection({ TRADINGAGENTS_HOME: home }),
    write: (discovery) => writeFileSync(join(home, "config.json"), JSON.stringify({ discovery })),
  };
}

test("no settings preserves Codex arguments and legacy records; explicit model changes version", (t) => {
  const { read, write } = fixture(t);
  const initial = read();
  assert.equal(initial.provider, "codex");
  assert.equal(sameExperiment({}, initial), true);
  write({ provider: "codex" });
  assert.deepEqual(read(), initial);
  assert.ok(!args(true).includes("--model"));
  write({ provider: "codex", providers: { codex: { model: "test-model" } } });
  assert.ok(args(false, read().model).includes("test-model"));
  assert.ok(!sameExperiment(initial, read()));
  assert.ok(!sameExperiment({}, read()));
  for (const provider of ["claude", "gemini"]) {
    write({ provider });
    const a = read();
    assert.ok(a.model);
    assert.ok(!sameExperiment({}, a));
    write({ provider, providers: { [provider]: { model: "other" } } });
    assert.ok(!sameExperiment(a, read()));
  }
  write({ provider: "anything" });
  assert.throws(read, /Unsupported/);
  write({ provider: "claude", providers: { claude: { enabled: false } } });
  assert.throws(read, /Disabled/);
});

const schema = z.strictObject({ value: z.string() });
const text = '{"value":"ok"}';
function reply(provider, web) {
  return provider === "claude"
    ? {
        stop_reason: "end_turn",
        content: [
          ...(web
            ? [
                { type: "server_tool_use", name: "web_search" },
                { type: "web_search_tool_result", content: [{ type: "web_search_result" }] },
              ]
            : []),
          { type: "text", text },
        ],
        usage: { input_tokens: 8, cache_read_input_tokens: 2, output_tokens: 5 },
      }
    : {
        status: "completed",
        steps: [
          ...(web
            ? [
                { type: "google_search_call", arguments: { queries: ["test"] } },
                { type: "google_search_result", result: [{ search_suggestions: "test" }] },
              ]
            : []),
          { type: "model_output", content: [{ type: "text", text }] },
        ],
        usage: {
          total_tokens: 15,
          total_input_tokens: 10,
          total_cached_tokens: 2,
          total_output_tokens: 4,
          total_thought_tokens: 1,
        },
      };
}

for (const provider of ["claude", "gemini"]) {
  test(`${provider} search, private analysis, schema, tool errors and usage`, async () => {
    const call = (web, request, shape = schema) =>
      hosted({ provider, model: "sample" }, "secret", "question", shape, { web }, request);
    for (const web of [true, false]) {
      const out = await call(web, async (url, options) => {
        assert.equal(
          new URL(url).hostname,
          provider === "claude" ? "api.anthropic.com" : "generativelanguage.googleapis.com",
        );
        const body = JSON.parse(options.body);
        assert.equal(body.model, "sample");
        assert.equal(!!body.tools, web);
        assert.equal(options.redirect, "error");
        assert.ok(!options.body.includes("secret"));
        if (provider === "gemini") assert.equal(body.store, false);
        return Response.json(reply(provider, web));
      });
      assert.deepEqual(out.answer, { value: "ok" });
      assert.equal(out.receipt.searches, Number(web));
      assert.deepEqual(out.receipt.usage, { input_tokens: 10, output_tokens: 5, cached_input_tokens: 2 });
      await assert.rejects(
        call(web, () => Response.json(reply(provider, !web))),
        /search/,
      );
    }
    const bad = reply(provider, true);
    delete bad.usage;
    await assert.rejects(
      call(true, () => Response.json(bad)),
      /unsettled/,
    );
    const extra = reply(provider, false);
    (extra.steps ?? extra.content).push({ type: "function_call" });
    await assert.rejects(
      call(false, () => Response.json(extra)),
      /forbidden/,
    );
    await assert.rejects(
      call(true, () => Response.json(reply(provider, true)), z.strictObject({})),
      /Invalid/,
    );
    let requests = 0;
    await assert.rejects(
      call(true, () => {
        requests++;
        return new Response("secret", { status: 401 });
      }),
      { message: `${provider} authentication` },
    );
    assert.equal(requests, 1);
  });
}

test("one selection per process, isolated caches, existing credentials and common budget", async (t) => {
  const { home, write } = fixture(t);
  const env = process.env,
    base = root.href;
  const db = journal(":memory:");
  t.after(() => {
    root.href = base;
    process.env = env;
    db.close();
  });
  root.href = pathToFileURL(`${home}/`).href;
  process.env = {
    TRADINGAGENTS_HOME: home,
    GEMINI_API_KEY: "unused-key",
    ANTHROPIC_API_KEY: "test-credential-123456789",
  };
  write({ provider: "claude" });
  const key = ["search", "same question"];
  keep(`cache/${hash(key)}.json`, { answer: "legacy" });
  await assert.rejects(memo(key, false), /not cached/);
  assert.equal(selection().provider, "claude");
  write({ provider: "gemini" });
  assert.equal(workerSettings().GEMINI_API_KEY, undefined);
  assert.equal(workerSettings().ANTHROPIC_API_KEY, process.env.ANTHROPIC_API_KEY);
  assert.equal(environment().ANTHROPIC_API_KEY, undefined);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.headers["x-api-key"], process.env.ANTHROPIC_API_KEY);
    assert.equal(url, "https://api.anthropic.com/v1/messages");
    calls++;
    return Response.json(reply("claude", !!JSON.parse(options.body).tools));
  });
  const search = () => memo(key, true, () => invoke("question", schema));
  const result = await context.run({ db, task: "one" }, search);
  const usage = JSON.parse(db.get("SELECT usage FROM calls").usage);
  assert.equal(usage.tokens, 15);
  assert.equal(usage.experiment, result.receipt.experiment);
  assert.equal(result.receipt.provider, "claude");
  assert.deepEqual(await search(), result);
  assert.equal(calls, 1);
  const counter = await askJson("system", "private", schema);
  assert.equal(counter.receipt.experiment, result.receipt.experiment);
  assert.deepEqual(counter.receipt.usage, { input: 10, output: 5 });
  assert.equal(counter.receipt.searches, 0);
  assert.equal(calls, 2);
});
