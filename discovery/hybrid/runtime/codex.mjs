import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

const off = [
  "shell_tool",
  "unified_exec",
  "apps",
  "plugins",
  "hooks",
  "browser_use",
  "computer_use",
  "multi_agent",
  "multi_agent_v2",
  "in_app_browser",
  "code_mode",
];
export const cli = "/opt/homebrew/bin/codex";
export function environment() {
  return {
    HOME: process.env.HOME,
    ...(process.env.DISCOVERY_LAB === "online" && process.env.DISCOVERY_CLI_HOME
      ? { CODEX_HOME: process.env.DISCOVERY_CLI_HOME }
      : {}),
    PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin",
    LANG: "en_US.UTF-8",
    ...(process.env.TMPDIR ? { TMPDIR: process.env.TMPDIR } : {}),
  };
}
export function args(web, model) {
  return [
    "--ask-for-approval",
    "never",
    ...(web ? ["--search", "-c", 'web_search="live"'] : ["-c", 'web_search="disabled"']),
    "exec",
    ...(model ? ["--model", model] : []),
    "--sandbox",
    "read-only",
    "--ephemeral",
    "--ignore-user-config",
    "-c",
    'model_reasoning_effort="low"',
    ...off.flatMap((k) => ["--disable", k]),
    "--json",
    "--output-schema",
    "answer.schema.json",
    "-",
  ];
}
export function stream() {
  const receipt = { searches: 0, usage: null, tools: [], messages: 0 };
  let last = "",
    failure = "",
    failed = false;
  function push(line) {
    const e = JSON.parse(line);
    if (e.type === "turn.failed") failed = true;
    if (e.type === "error" || e.type === "turn.failed")
      failure = String(e.error?.message ?? e.message ?? "failed");
    if (e.type === "turn.completed") receipt.usage = e.usage;
    const t = e.item?.type;
    if (!t) return;
    if (t === "error") {
      failure = String(e.item.message ?? "client error");
      return;
    }
    if (t === "agent_message" && e.type === "item.completed") {
      last = e.item.text;
      receipt.messages++;
    }
    if (t === "web_search" && e.type === "item.completed") receipt.searches++;
    if (!["agent_message", "reasoning", "todo_list", "plan", "web_search"].includes(t))
      throw Error(`forbidden tool ${t}`);
    if (t === "web_search" && !receipt.tools.includes(t)) receipt.tools.push(t);
  }
  function finish(schema, web, code) {
    if (code !== 0 || !last || failed)
      throw Error(
        /auth|sign in|login|401/i.test(failure)
          ? "Codex authentication"
          : /limit|quota|429/i.test(failure)
            ? "Codex quota"
            : "Codex failed",
      );
    if (web && !receipt.searches) throw Error("no live search recorded");
    if (!web && receipt.searches) throw Error("unexpected search");
    return { answer: schema.parse(JSON.parse(last)), receipt };
  }
  return { push, finish };
}
export async function invoke(prompt, schema, { web = true, timeout = 150000, command = cli, model } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "ta-g13-"));
  const env = environment(),
    start = Date.now();
  try {
    execFileSync("/usr/bin/git", ["init", "-q"], { cwd: dir, env, timeout: 4000 });
    const shape = z.toJSONSchema(schema);
    delete shape.$schema;
    writeFileSync(join(dir, "answer.schema.json"), JSON.stringify(shape), { mode: 0o600 });
    const child = spawn(
      (process.env.DISCOVERY_LAB === "online" && process.env.DISCOVERY_NATIVE) || command,
      args(web, model),
      {
        cwd: dir,
        env,
        detached: true,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    let buffer = "",
      failure;
    const state = stream();
    function stop(reason) {
      failure ??= reason;
      if (child.pid)
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          child.kill("SIGKILL");
        }
    }
    const cancel = () => stop(Error("Codex cancelled"));
    process.once("SIGTERM", cancel);
    process.once("SIGINT", cancel);
    const timer = setTimeout(() => stop(Error("Codex time limit")), timeout);
    try {
      const closed = new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("close", resolve);
      });
      child.stdin.on("error", () => {});
      child.stdin.end(prompt);
      child.stderr.resume();
      child.stdout.setEncoding("utf8").on("data", (s) => {
        if (failure) return;
        try {
          buffer += s;
          if (buffer.length > 2000000) throw Error("oversized event");
          const lines = buffer.split("\n");
          buffer = lines.pop();
          for (const line of lines) if (line.trim()) state.push(line);
        } catch (e) {
          stop(e);
        }
      });
      const code = await closed;
      if (failure) throw failure;
      if (buffer.trim()) state.push(buffer);

      const result = state.finish(schema, web, code);
      return {
        ...result,
        receipt: { ...result.receipt, elapsedMs: Date.now() - start, at: new Date().toISOString() },
      };
    } finally {
      clearTimeout(timer);
      process.off("SIGTERM", cancel);
      process.off("SIGINT", cancel);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
