import { aSearch, ask, cut, events, once } from "./common.mjs";

for (const [i, x] of events.entries()) {
  const { request, shape } = aSearch.researchRequest(x.incident, cut);
  const first = await once("first-" + i, () => ask(request, shape));
  console.log(
    i,
    x.eventKey,
    first.answer.question,
    first.answer.ideas.map((c) => c.symbol),
    first.receipt.searches,
  );
}
console.log("events", events.length);
