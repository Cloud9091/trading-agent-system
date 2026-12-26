import { writeFileSync } from "node:fs";
import { loadSettings, resolvePaths } from "../../dist/config/index.js";
import { evaluate } from "../evaluate.ts";
import { loadTape } from "../market.ts";
import { tape as historical, id, policy, research } from "../read.ts";
import { cache, put, root } from "./io.ts";
import { prepare } from "./manifest.ts";

process.umask(0o077);
const current = process.argv.includes("--current-prices");
const tape = current ? loadTape() : historical;
const settings = await loadSettings(process.env, { paths: resolvePaths() });
if (!settings.model) throw Error("No model selected");
const previous = evaluate(research, historical, policy.windows);
const baseline = {
  start: previous.rows[0]?.day,
  end: policy.market.through,
  hits: previous.all.hits,
  count: previous.all.graded,
  opportunities: previous.opportunities.length,
  digest: previous.digest,
};
const plan = prepare(settings.model.model, tape, baseline);
const key = cache({ ...plan, sourceRun: current ? "current-replay" : id }, "plans");
put(`runs/${key}/tape.json`, tape);
writeFileSync(new URL("CURRENT", root), key);
console.log(key, plan.obs.length, plan.research.cards.length, plan.gaps, plan.research.log);
