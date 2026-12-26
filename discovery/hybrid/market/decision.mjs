import { blocked } from "../experts/analysis.mjs";
import { id } from "../memory/cases.mjs";
import { graphAt } from "../memory/ecosystem.mjs";
import { observeAll, panelFor, tracePropagation } from "./attention.mjs";
import { normalizeRelations } from "./ecosystem.mjs";
import { assessEvidence } from "./verification.mjs";
export function prepareDecision(db, view, answer, tape, packet, options) {
  if (view.cut !== packet.cut || !(Date.parse(packet.received) >= Date.parse(view.cut)))
    throw Error("invalid evidence clock");
  const past = graphAt(db, "I", view.cut);
  const sealed = packet.received;
  const news = view.news.filter((n) => !blocked(n, { sources: [] }));
  const refs = new Map(news.map((n) => [n.url, id([n.eventKey, n.url, n.quote, n.revision])]));
  for (const x of packet.cases) for (const e of x.evidence) refs.set(e.url, id([e.url, e.quote, e.fact]));
  const signals = db
    .all("SELECT body FROM signals WHERE observed<=? AND prior IS NOT NULL ORDER BY observed", sealed)
    .map((x) => JSON.parse(x.body));
  const graph = normalizeRelations(past, answer, news, refs, signals, options.ecosystem, sealed);
  // Keep the exact raw evidence key beside the compact relation's version hash.
  const sources = Array.from(refs, ([url, digest]) => ({ digest, url }));
  const seen = new Set(graph.edges.map((x) => x.key));
  for (const x of past.waiting ?? [])
    if (!seen.has(x.key) && !graph.held.some((y) => y.key === x.key)) graph.held.push(x);
  const panel = panelFor(tape, view.cut, graph);
  const observations = observeAll(panel, past.history);
  const propagation = tracePropagation(graph.paths, [...past.history, ...observations], panel.days);
  const safe = (xs) => xs.filter((x) => !blocked(x, { sources: [] }));
  return {
    ...packet,
    cases: assessEvidence(packet, graph, past),
    next: {
      graph,
      sources,
      observations,
      propagation,
      leads: safe(answer.leads ?? []).filter((l) => l.question && l.refs.some((r) => refs.has(r))),
      fieldIdeas: safe(answer.fieldIdeas),
      comparisons: safe(answer.comparisons),
      options,
      sealed,
    },
  };
}
