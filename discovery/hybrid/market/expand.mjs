import { graphAt } from "../memory/ecosystem.mjs";
import { recordHints, recordLead } from "../memory/leads.mjs";
import { loadPanel } from "../runtime/universe.mjs";
import { followers } from "./followers.mjs";
import { collectLeads, selectHints } from "./leads.mjs";
import { industryGroups, universeAt } from "./universe.mjs";
export function augment(input, cut) {
  const panel = loadPanel(cut);
  if (panel.version) {
    Object.assign(input.prices, panel.prices);
    input.amounts = panel.amounts;
    input.attentionFeed = panel.attentionFeed;
    input.panel = panel.version;
    input.groups = [...input.groups, ...industryGroups(universeAt(cut, panel.members))];
    input.routes = followers(input.prices, cut, input.groups);
  }
  return input;
}
export function planExpansion(past, cut, plan) {
  const grouped = new Map();
  const offset = Number.isFinite(Date.parse(cut)) ? Math.floor(Date.parse(cut) / 86400000) : 0;
  const lastSeen = past.lastSeen ?? new Map();
  for (const e of past.edges
    .filter((e) => e.state !== "withdrawn")
    .sort(
      (a, b) =>
        Number(!!b.due && b.due <= cut) - Number(!!a.due && a.due <= cut) ||
        (lastSeen.get(a.key) ?? "").localeCompare(lastSeen.get(b.key) ?? "") ||
        a.observed.localeCompare(b.observed),
    )) {
    if (!grouped.has(e.root)) grouped.set(e.root, []);
    grouped.get(e.root).push(e);
  }
  const paths = [];
  const queue = [...grouped.values()];
  // Rotate across roots, even if their evidence has not changed.
  if (queue.length) queue.push(...queue.splice(0, offset % queue.length));
  for (let i = 0; i < past.edges.length && paths.length < plan.newEdgesPerRun; i++)
    for (const list of queue) {
      const e = list[i];
      if (e && paths.length < plan.newEdgesPerRun)
        paths.push({
          key: e.key,
          root: e.root,
          from: e.from,
          to: e.to,
          condition: e.condition,
          next: e.next,
          counter: e.counter,
          refs: e.refs,
        });
    }
  return { paths, limits: plan, waiting: past.waiting?.slice(0, plan.newEdgesPerRun) };
}
export function expandContext(db, input, cut, options, base) {
  const plan = options.discoveryPlan,
    past = graphAt(db, "I", cut);
  const all = collectLeads(input, past, plan, cut),
    hints = selectHints(all, plan);
  if (!options.enabled.includes("follower")) hints.themes = [];
  recordHints(db, cut, all, hints, cut);
  const ecosystem = planExpansion(past, cut, plan.ecosystem);
  for (const e of ecosystem.paths)
    recordLead(db, cut, "expanded", { subject: e.key, origin: e.root, premise: "expand" }, cut);
  return { ...base, ...hints, ecosystem };
}
