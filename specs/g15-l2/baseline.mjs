import { aSearch, ask, cut, events, once, read } from "./common.mjs";

for (const [i, x] of events.entries()) {
  const prior = read("first-" + i).answer;
  if (!prior.question.trim()) continue;
  const { request, shape } = aSearch.researchRequest(x.incident, cut, prior);
  const result = await once("A-" + i, () => ask(request, shape));
  console.log(
    i,
    result.receipt.searches,
    result.answer.ideas.map((c) => [c.symbol, c.role]),
  );
}
