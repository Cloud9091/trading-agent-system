import { batch } from "./batch.mjs";
import { model } from "./model.mjs";
import { gapPrompt, second } from "./research.ts";

const { cases, config, paths } = await batch();
const llm = model(config, paths, process.argv.includes("--online"));
const tasks = [...cases];
async function worker() {
  while (tasks.length) {
    const { card } = tasks.shift();
    try {
      const res = await llm.ask("alternative", gapPrompt(card.x), second);
      console.log(card.x.group, res.answer.route?.lens ?? "abstain");
    } catch (e) {
      console.log(card.x.group, e.issues ? "schema" : e.message.slice(0, 60));
      process.exitCode = 1;
    }
  }
}
await Promise.all([worker(), worker()]);
console.log(llm.stats());
