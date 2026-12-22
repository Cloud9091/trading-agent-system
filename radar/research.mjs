import { fileURLToPath } from "node:url";
import { loadSettings, resolvePaths } from "../dist/config/index.js";
import { numberCitations, sourceLine, VERSION } from "../dist/contracts/index.js";
import { createEngine, dataToolNames, loadCatalog, resolveContextWindow } from "../dist/engine/index.js";
export async function agents(names, bindings = {}) {
  const local = (dir) => fileURLToPath(new URL(dir, import.meta.url));
  const catalog = await loadCatalog({ agents: local("agents"), skills: local("skills") }, dataToolNames());
  const agents = catalog.agents.filter((x) => names.includes(x.name));
  if (agents.length !== names.length)
    throw Error(`Check agent names: ${names} ${catalog.notices.join(", ")}`);
  for (const agent of agents) {
    const extra = bindings[agent.name] ?? [];
    for (const name of extra)
      if (!catalog.skills.some((s) => s.name === name)) throw Error("missing skill " + name);
    agent.skills = [...new Set([...agent.skills, ...extra])];
  }
  return { ...catalog, agents };
}
export function countStep(agent, event) {
  if (!agent || event.type !== "model.step.completed") return;
  agent.steps = (agent.steps ?? 0) + 1;
  for (const u of [event.usage, event.setAside])
    if (u) {
      agent.input = (agent.input ?? 0) + u.inputTokens;
      agent.output = (agent.output ?? 0) + u.outputTokens;
    }
}
export async function research(question, cfg) {
  const { agents: names, tokens, minutes } = cfg;
  if (
    (!names.length && !cfg.summary) ||
    !Number.isInteger(tokens) ||
    tokens <= 0 ||
    !Number.isInteger(minutes) ||
    minutes < 1
  )
    throw Error("Invalid research budget");
  const catalog = await agents(names, cfg.skills);
  const paths = resolvePaths();
  const settings = await loadSettings(process.env, {
    paths,
    limits: { question: { time: `${minutes}m`, tokens }, subagentsPerQuestion: names.length || 1 },
  });
  if (settings.problems.length || !settings.model || (!cfg.summary && !settings.tauricKey))
    throw Error(`Check model and Tauric configuration ${settings.problems.join(" ")}`);
  const { model } = settings;
  const { window } = await resolveContextWindow(model, { chatgptAuthPath: paths.chatgptAuth });
  const engine = createEngine({
    model,
    version: VERSION,
    catalog,
    asks: false,
    limits: settings.limits,
    contextWindow: window,
    chatgptAuthPath: paths.chatgptAuth,
    secrets: settings.keys,
    ...(cfg.summary ? { providers: {} } : { tauricKey: settings.tauricKey }),
  });
  const turn = engine.ask(question);
  const runs = {},
    errors = [];
  let sources = [];
  for await (const { run, event: e } of turn.events) {
    if (e.type === "agent.started") console.log("starting", e.agent, e.model);
    if (e.type === "agent.started") runs[run] = { name: e.agent, model: e.model, done: false };
    countStep(runs[run], e);
    if (e.type === "agent.completed") runs[run].done = true;
    if (e.type === "turn.completed") sources = e.sources ?? [];
    if (["agent.failed", "tool.failed"].includes(e.type)) errors.push(`${e.type} ${run}`);
  }
  const out = await turn.outcome;
  const text = numberCitations(out.answer, sources).trim();
  const complete =
    out.status === "completed" && names.every((n) => Object.values(runs).some((r) => r.name === n && r.done));
  return {
    complete,
    model: model.model,
    reasoning: model.reasoning,
    runs,
    errors,
    status: out.status,
    usage: out.usage,
    ms: out.durationMs,
    answer: out.answer,
    sources: sources.map(sourceLine),
    text: `${text}\n\n${sources.map(sourceLine).join("\n")}`,
  };
}
