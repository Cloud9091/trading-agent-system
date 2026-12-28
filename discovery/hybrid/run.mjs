import { markDelivery, saveResearch } from "./memory/ideas.mjs";
import { execution, isolate } from "./runtime/execution.mjs";

isolate();

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hash } from "../domain.ts";
import { contract } from "./contracts.ts";
import { refreshDashboard } from "./dashboard/view.mjs";
import { prepareExpansion, requestContext } from "./market/discovery.mjs";
import { loadPlan } from "./memory/discovery.mjs";
import { context, journal } from "./memory/journal.mjs";
import { seed } from "./memory/watch.mjs";
import { optionalEstimate } from "./ops/plan.mjs";
import { render } from "./report.mjs";
import { research, researchIO } from "./research.mjs";
import { sameExperiment } from "./runtime/config.mjs";
import { input } from "./search.mjs";
import { keep, publish, read, root } from "./store.mjs";

process.umask(0o077);
const args = process.argv.slice(2);
const online = args.includes("--online");
const names = args.filter((x) => !x.startsWith("--"));
const replay = !names.length && !online;
if (
  args.some((x) => x.startsWith("--") && !["--online", "--replay"].includes(x)) ||
  (online && !names.length) ||
  (args.includes("--replay") && !replay)
)
  throw Error("run.mjs [--replay | fiber software [--online]]");
const db = online ? journal() : null;
async function main() {
  let key, run;
  if (replay) {
    key = readFileSync(new URL("CURRENT", root), "utf8").trim();
    if (!/^[a-f0-9]{64}$/.test(key)) throw Error("invalid snapshot");
    run = read(`runs/${key}.json`);
    if (!run || hash(run) !== key) throw Error("missing snapshot");
  } else {
    const cut = new Date().toISOString().slice(0, 10),
      cases = [];
    const requested = names.map(input);
    const priorKey =
      online && existsSync(new URL("CURRENT", root))
        ? readFileSync(new URL("CURRENT", root), "utf8").trim()
        : "";
    const previous = /^[a-f0-9]{64}$/.test(priorKey) ? read(`runs/${priorKey}.json`) : null;
    if (previous && hash(previous) === priorKey) {
      seed(db, previous, priorKey);
    }
    for (const x of requested) {
      const expand = online && execution.catalog;
      const payload = online && execution.roles ? requestContext(db, x) : null;
      const initial = payload?.evidence ?? null;
      const priorPlan = expand ? loadPlan(db, x, new Date().toISOString()) : null;
      const revision = expand ? hash([payload.followups, payload.branches, priorPlan?.digest]) : null;
      const task = hash(["discover", x.url, x.day, cut, ...(expand ? [revision] : [])]);
      const saved = previous?.cases.find(
        (c) =>
          c.cut === cut &&
          (!expand || (c.expansion?.digest === priorPlan?.digest && c.discoveryInput === revision)) &&
          hash(c.event) === hash(x) &&
          !!c.selection === execution.roles &&
          (!execution.roles || (c.contract === contract && hash(c.initial ?? null) === hash(initial))) &&
          c.critic &&
          sameExperiment(c.critic.receipt) &&
          c.rounds.every((r) => sameExperiment(r.receipt)),
      );
      const result =
        saved ??
        (online
          ? await context.run({ db, task }, () =>
              research(
                x,
                cut,
                true,
                expand
                  ? {
                      ...researchIO,
                      allowAdditional: () =>
                        !optionalEstimate(db, new Date().toISOString(), "search", 0).hold,
                      expand: (event, first) => prepareExpansion(db, event, first, { payload }),
                    }
                  : researchIO,
                priorPlan,
                initial,
              ),
            )
          : await research(x, cut, false));

      if (expand && !saved)
        result.discoveryInput = hash([payload.followups, payload.branches, result.expansion?.digest]);
      cases.push(result);
      console.log(
        x.id,
        result.rounds.length,
        result.claims.map((c) => c.proof.via ?? c.proof.reason ?? c.proof.status),
        result.firms.map((f) => `${f.symbol} ${f.status}`),
        result.critic?.answer.interest,
        result.gaps,
      );
    }
    if (previous && hash(previous.cases) === hash(cases) && !execution.roles) {
      console.log("unchanged", fileURLToPath(new URL("report.html", root)));
      return;
    }
    run =
      previous && hash(previous.cases) === hash(cases)
        ? previous
        : { created: new Date().toISOString(), cases };
    key = hash(run);
    if (run !== previous) keep(`runs/${key}.json`, run);
  }

  const decisions = online
    ? run.cases.filter((c) => c.selection).map((c) => saveResearch(db, c, run.created))
    : [];
  const html = render(run, key);
  publish(`runs/${key}.html`, html);
  const good = run.cases.some((c) => c.rounds.length);
  if (good && (online || replay)) {
    publish("report.html", html);
    for (const id of decisions) markDelivery(db, id, "local-research", new Date().toISOString(), html);
    if (!replay) {
      seed(db, run, key);
      publish("CURRENT", key);
      refreshDashboard(db);
    }
  }
  console.log(fileURLToPath(new URL(good && (online || replay) ? "report.html" : `runs/${key}.html`, root)));
  if (!good) process.exitCode = 1;
}
try {
  await main();
} finally {
  db?.close();
}
