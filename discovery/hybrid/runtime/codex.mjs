import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { citations } from "./citations.mjs";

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
    PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin",
    LANG: "en_US.UTF-8",
    ...(process.env.TMPDIR ? { TMPDIR: process.env.TMPDIR } : {}),
  };
}
export function args(web, model, effort = "low") {
  if (!["low", "high"].includes(effort)) throw Error("Invalid reasoning effort");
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
    `model_reasoning_effort="${effort}"`,
    ...off.flatMap((k) => ["--disable", k]),
    "--json",
    "--output-schema",
    "answer.schema.json",
    "-",
  ];
}
export function stream() {
  const receipt = { searches: 0, usage: null, tools: [], messages: 0 };
  const pages = [];
  // What was asked, listed and read. It separates "never listed" from "seen and passed over".
  const trail = { queries: new Set(), shown: new Map(), read: new Set() };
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
    if (t === "web_search" && e.type === "item.completed") {
      receipt.searches++;
      // Absent in older clients. A search query alone names no document.
      const action = e.item.action;
      if (["open_page", "find_in_page"].includes(action?.type))
        pages.push({ url: action.url, kind: "opened" });
      for (const q of action?.queries ?? [e.item.query]) if (q) trail.queries.add(String(q).slice(0, 400));
      for (const r of e.item.results ?? []) {
        if (typeof r.url !== "string" || r.url.length > 1000) continue;
        if (/view/.test(r.ref_id ?? "")) trail.read.add(r.url);
        else if (trail.shown.size < 5000) trail.shown.set(r.url, String(r.title ?? "").slice(0, 160));
      }
    }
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
    const found = citations(pages);
    const seen = {
      queries: [...trail.queries],
      shown: [...trail.shown].map(([url, title]) => ({ url, title })),
      read: [...trail.read],
    };
    return {
      answer: schema.parse(JSON.parse(last)),
      receipt: {
        ...receipt,
        ...(found.length ? { citations: found } : {}),
        ...(Object.values(seen).some((x) => x.length) ? { trail: seen } : {}),
      },
    };
  }
  return { push, finish };
}
export async function invoke(
  prompt,
  schema,
  { web = true, timeout = 150000, maxSearches = 3, command = cli, model, effort, parse } = {},
) {
  const argv = args(web, model, effort);
  const dir = mkdtempSync(join(tmpdir(), "ta-g13-"));
  const env = environment(),
    start = Date.now();
  try {
    execFileSync("/usr/bin/git", ["init", "-q"], { cwd: dir, env, timeout: 4000 });
    const shape = z.toJSONSchema(schema);
    delete shape.$schema;
    writeFileSync(join(dir, "answer.schema.json"), JSON.stringify(shape), { mode: 0o600 });
    const child = spawn(command, argv, {
      cwd: dir,
      env,
      detached: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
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

      const result = state.finish(parse ? { parse } : schema, web, code);
      return {
        ...result,
        receipt: {
          ...result.receipt,
          searchLimit: web ? maxSearches : 0,
          searchControl: web ? "observed" : "disabled",
          elapsedMs: Date.now() - start,
          at: new Date().toISOString(),
        },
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
