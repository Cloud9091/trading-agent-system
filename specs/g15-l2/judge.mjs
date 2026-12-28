import { existsSync } from "node:fs";
import { ask, cut, events, h, model, once, read } from "./common.mjs";

const { reviewArgs } = await h("review", "B");
const { hash } = await h("store", "B");
const { journal } = await h("memory/journal", "B");
const { saveResearch } = await h("memory/ideas", "B");
const { savePlan, loadPlan } = await h("memory/discovery", "B");
const db = journal(":memory:", 8);
const live = process.argv.includes("--live");
for (const [i, x] of events.entries()) {
  for (const arm of ["A", "B"]) {
    if (!existsSync(arm + "-" + i + ".json")) continue;
    const { research } = await h("research", arm);
    const { checkCompany, checkSection } = await h("finance", arm);
    const { verify } = await h("documents", arm);
    const { researchRequest } = await h("search", arm);
    const a = read("first-" + i),
      b = read(arm + "-" + i);
    let plan;
    if (arm === "B") {
      const p = read("expansion-" + i);
      savePlan(db, x.incident, p, read("snapshot"));
      plan = loadPlan(db, x.incident, b.receipt.at);
      if (!plan) throw Error("bad clock");
    }
    const result = await research(
      x.incident,
      cut,
      live,
      {
        search: async (event, day, _online, prior, extra) => {
          const { request, shape } = researchRequest(event, day, prior, true, extra);
          const original = prior ? b : a;
          shape.parse(original.answer);
          if (prior && arm === "B" && !extra) throw Error("missing extra");
          if (request !== researchRequest(event, day, prior, true, prior ? plan?.task : undefined).request)
            throw Error("different prompt");
          return original;
        },
        verify,
        checkCompany,
        checkSection,
        critique: async (data) => {
          const [system, text, schema] = reviewArgs(data);
          const reply = await once("critic-" + arm + "-" + i, async () => ({
            ...(await ask(system + "\n" + text, schema, false)),
            key: hash([system, text, model]),
          }));
          if (reply.key !== hash([system, text, model])) throw Error("critic replay changed");
          return reply;
        },
      },
      plan,
    );
    if (!result.critic) throw Error("no review " + arm + i + " " + result.gaps);
    const run = saveResearch(db, result, result.critic.receipt.at);
    const report = {
      run,
      selected: result.selection.candidates.map((x) => x.symbol),
      review: result.critic.answer.interest,
      ideas: result.selection.ideas.map((x) => [
        x.symbol,
        x.role,
        x.horizon,
        x.verification.status,
        !!x.review,
      ]),
      proofs: result.claims.map((c) => c.proof.status),
      gaps: result.gaps,
      finance: result.firms.map((x) => x.status),
    };
    const saved = await once("report-" + arm + "-" + i, async () => report);
    if (hash(report) !== hash(saved)) throw Error("replay mismatch " + arm + i);
    console.log(i, arm, JSON.stringify(report));
  }
}
db.close();
