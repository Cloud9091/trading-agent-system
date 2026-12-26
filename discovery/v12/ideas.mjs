import { loadSettings, resolvePaths } from "../../dist/config/index.js";
import { readRun } from "../v11/result.ts";
import { model } from "./model.mjs";
import { proposal, propose } from "./research.ts";
import { intake } from "./settings.ts";

process.umask(0o077);
const paths = resolvePaths();
const llm = model(await loadSettings(process.env, { paths }), paths, process.argv.includes("--online"));
const selected = intake(readRun().plan.research.cards);
const tasks = process.argv.includes("--pilot") ? selected.slice(0, 1) : selected;
async function worker() {
  while (tasks.length) {
    const c = tasks.shift();
    try {
      const res = await llm.ask("propose", propose(c.x), proposal);
      console.log(c.x.group, res.answer.routes.map((r) => r.lens).join(","));
    } catch (e) {
      console.log(c.x.group, e.issues?.map((i) => i.path) ?? e.message.slice(0, 60));
      process.exitCode = 1;
    }
  }
}
await Promise.all([worker(), worker()]);
console.log(llm.stats());
