import { existsSync, readdirSync } from "node:fs";
import { ask, events, h, once, read, save } from "./common.mjs";

const { planBranches } = await h("market/scan", "B");
const { resolveBranches } = await h("market/catalog", "B");
const out = [];
for (const [i, x] of events.entries()) {
  const result = await once("plan-" + i, () =>
    planBranches(x.incident, read("first-" + i).answer, (msg, shape) => ask(msg, shape, false)),
  );
  out.push({ ...result.answer, eventKey: x.eventKey || x.incident.url, revision: "new" });
}
const catalog = read(
  readdirSync(".")
    .find((x) => x.startsWith("toss-") && read(x.slice(0, -5)).data[0]?.depth !== undefined)
    .slice(0, -5),
);
const routes = out.map((x) => ({ ...x, branches: resolveBranches(x, catalog.data) }));
if (!existsSync("resolved.json")) save("resolved", routes);
for (const x of routes)
  console.log(x.branches.map((b) => [b.field, b.sectorId, b.companies.map((y) => y.symbol)]));
