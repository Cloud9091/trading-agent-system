import { readdirSync } from "node:fs";
import { ask, cut, events, h, news, once, read } from "./common.mjs";

const { expansion } = await h("market/expand", "B");
const { researchRequest } = await h("search", "B");
const { fromScan } = await h("market/ideas", "B");
const { scan } = await import("./common.mjs");
const packet = fromScan(scan.answer, news, scan.receipt.at);
const catalog = read(
  readdirSync(".")
    .find((x) => x.startsWith("toss-") && read(x.slice(0, -5)).data[0]?.depth !== undefined)
    .slice(0, -5),
).data;
const routes = read("resolved");
const snapshot = read("snapshot");
for (const [i, x] of events.entries()) {
  const prior = read("first-" + i).answer;
  const route = routes[i];
  const plan = await once("expansion-" + i, async () =>
    expansion({
      event: route,
      branches: route.branches,
      catalog,
      snapshot,
      recorded: new Date().toISOString(),
      baseline: [...new Set([...x.symbols, ...prior.ideas.map((y) => y.symbol)])],
      followups: packet.followups.filter((q) =>
        packet.ideas.some((y) => y.id === q.idea && y.eventId === x.incident.url),
      ),
    }),
  );
  console.log(
    i,
    plan.selected.map((x) => [x.symbol, x.disposition]),
    plan.rows.length,
    plan.gaps,
  );
  const { request, shape } = researchRequest(x.incident, cut, prior, true, plan.task);
  const second = await once("B-" + i, () => ask(request, shape));
  console.log(
    i,
    second.receipt.searches,
    second.answer.ideas.map((x) => [x.symbol, x.role]),
  );
}
