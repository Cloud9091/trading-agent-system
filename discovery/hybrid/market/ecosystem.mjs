import { blocked } from "../experts/analysis.mjs";
import { id } from "../memory/cases.mjs";

const keyOf = (x) => id([x.root, x.from, x.to, x.kind, x.buyer, x.spend, x.horizon]);
export function affectedPaths(paths, keys) {
  const changed = new Set(keys);
  return paths.filter((p) => p.some((e) => changed.has(e.key)));
}
export function pathsFrom(edges) {
  const out = [],
    index = new Map();
  for (const e of edges) {
    if (e.state === "withdrawn") continue;
    const k = id([e.root, e.from]);
    if (!index.has(k)) index.set(k, []);
    index.get(k).push(e);
  }
  // Keep every distinct dependency chain, with no return to a visited node.
  const queue = [...new Set(edges.map((e) => e.root))].sort().map((root) => ({ root, node: root, path: [] }));
  for (let i = 0; i < queue.length && out.length < 1500; i++) {
    const { root, node, path } = queue[i];
    for (const e of index.get(id([root, node])) ?? []) {
      if (e.to === root || path.some((a) => a.to === e.to)) continue;
      const next = [...path, e];
      out.push(next);
      queue.push({ root, node: e.to, path: next });
    }
  }
  return out;
}
export function normalizeRelations(past, answer, news, refs, signals, limits, at) {
  const existing = new Map(past.edges.map((e) => [e.key, e]));
  const known = new Map(news.map((n) => [n.eventKey, n.url]));
  const roots = new Set([...known.keys(), ...past.edges.map((x) => x.root)]);
  const nodes = new Map(answer.nodes.map((n) => [n.name, n]));
  const held = [],
    changes = new Map(),
    pending = new Map();
  const edits = new Map(
    signals
      .filter((x) => !x.unconfirmed && x.replacesUrl && x.proof?.status === "match")
      .map((x) => [x.replacesUrl, x]),
  );
  function revise(x, state) {
    const key = keyOf(x),
      prev = existing.get(key);
    const body = Object.fromEntries(
      [
        "root",
        "from",
        "to",
        "kind",
        "sign",
        "buyer",
        "spend",
        "condition",
        "counter",
        "next",
        "due",
        "horizon",
        "refs",
        "node",
        "revision",
        "factIds",
        "expectation",
      ].map((k) => [k, x[k] ?? null]),
    );
    const digest = id([body, state]);
    if (prev?.digest === digest) return;
    changes.set(key, {
      ...body,
      key,
      prior: prev?.id ?? null,
      id: id([key, prev?.id, digest]),
      digest,
      state,
      observed: at,
    });
  }
  for (const e of past.edges) {
    const update = e.refs.map((r) => edits.get(r)).find(Boolean);
    if (update)
      revise({ ...e, revision: update.url }, update.revision === "withdrawal" ? "withdrawn" : "review");
  }
  const candidates = limits.enabled ? answer.relations : [];
  for (const x of candidates) {
    const key = keyOf(x);
    const node = nodes.get(x.to) ?? existing.get(key)?.node;
    const links = [...new Set(x.refs.filter((r) => refs.has(r)))].sort();
    if (
      !node ||
      !roots.has(x.root) ||
      !x.from ||
      !x.to ||
      x.to === x.from ||
      x.to === x.root ||
      !links.length ||
      !x.condition ||
      blocked([x, node], { sources: [] })
    ) {
      held.push({ key, reason: "미확인 원천 또는 노드" });
      continue;
    }
    const y = {
      ...x,
      node,
      refs: links,
      factIds: links.map((r) => refs.get(r)),
      expectation:
        limits.eventDate === false
          ? (answer.roots.find((a) => a.eventKey === x.root) ?? null)
          : {
              ...answer.roots.find((a) => a.eventKey === x.root),
              date: news.find((n) => n.eventKey === x.root)?.date,
            },
    };
    const first = pending.get(key);
    if (first && first.sign !== x.sign) {
      pending.set(key, {
        ...first,
        sign: "uncertain",
        counter: x.condition,
        refs: [...new Set([...first.refs, ...links])].sort(),
      });
      continue;
    }
    pending.set(key, y);
  }
  const reachable = new Set([...roots].map((r) => id([r, r])));
  for (const p of pathsFrom(past.edges)) reachable.add(id([p[0].root, p.at(-1).to]));
  let added = 0;
  for (let d = 0; d < limits.extensionsPerPath; d++) {
    const frontier = new Set(reachable);
    for (const [key, x] of pending) {
      if (!frontier.has(id([x.root, x.from]))) continue;
      if (!existing.has(key) && added >= limits.newEdgesPerRun) continue;
      pending.delete(key);
      if (changes.has(key) || x.refs.some((r) => edits.has(r))) continue;
      if (!existing.has(key)) added++;
      revise(x, "open");
      reachable.add(id([x.root, x.to]));
    }
  }
  for (const [key, x] of pending)
    held.push({ key, root: x.root, from: x.from, to: x.to, next: x.next, reason: "다음 확장 대기" });
  const edges = [...new Map([...existing, ...changes]).values()].sort((a, b) => a.key.localeCompare(b.key));
  const paths = pathsFrom(edges);
  return {
    edges,
    updates: [...changes.values()],
    held,
    paths,
    affected: affectedPaths(pathsFrom(past.edges), changes.keys()).map((p) => p.map((e) => e.id)),
  };
}
export function livePaths(graph, root, field, horizon) {
  return graph.paths.filter(
    (p) =>
      p[0].root === root &&
      p.at(-1).to === field &&
      p.every(
        (e) =>
          e.state === "open" && e.sign !== "negative" && (horizon === "growth" || e.horizon !== "growth"),
      ),
  );
}
