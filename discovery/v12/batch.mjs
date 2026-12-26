import { loadSettings, resolvePaths } from "../../dist/config/index.js";
import { readRun } from "../v11/result.ts";
import { model } from "./model.mjs";
import { allocate, gapPrompt, proposal, propose, second } from "./research.ts";
import { intake, settings } from "./settings.ts";
export async function batch() {
  const paths = resolvePaths();
  const config = await loadSettings(process.env, { paths });
  const llm = model(config, paths, false);
  const run = readRun();
  const cases = [];
  for (const card of intake(run.plan.research.cards)) {
    const response = await llm.ask("propose", propose(card.x), proposal);
    cases.push({ card, ideas: response.answer, response });
  }
  const day = run.plan.policy.market.through;
  const end = `${day}T20:00:00.000Z`;
  const cfg = settings(process.argv);
  if (cfg.alternatives) {
    for (const c of cases) {
      try {
        c.other = await llm.ask("alternative", gapPrompt(c.card.x), second);
      } catch (e) {
        if (e.message !== "missing model response or budget") throw e;
      }
    }
  }
  const selected = allocate(cases, cfg.depth);
  const more = cases
    .filter((c) => c.other?.answer.route)
    .map((c) => ({ card: c.card, ideas: { routes: [c.other.answer.route] } }));
  if (cfg.extra)
    selected.push(...allocate(more, cfg.extra).filter((x) => !selected.some((s) => s.key === x.key)));
  return { cfg, run, cases, day, end, selected, paths, config };
}
