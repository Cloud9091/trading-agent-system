import { livePaths } from "../market/ecosystem.mjs";
export function order(a, b) {
  for (let i = 0; i < a.weights.length; i++)
    if (a.weights[i] !== b.weights[i]) return b.weights[i] - a.weights[i];
  return a.tie.localeCompare(b.tie);
}
export function rankFields({ fieldIdeas, graph, observations, cut, options, propagation = [] }) {
  const rows = fieldIdeas
    .map((x) => {
      const obs = observations.find((o) => o.name === x.field);
      const paths = livePaths(graph, x.root, x.field, x.horizon);
      const es = paths.map((p) => p.at(-1));
      const active = es.some((e) => e.sign === "positive" && e.condition && e.spend);
      const due = Date.parse(x.checkBy + "T23:59:59Z") - Date.parse(cut);
      const attention = options.attention !== false;
      const why = !paths.length
        ? "전파 근거 보류"
        : !x.invalid || !x.whyNext
          ? "판단 근거 미완"
          : due < 0
            ? "확인일 경과"
            : attention && obs?.lead
              ? "이미 주도"
              : attention && x.expected === "spread" && obs?.phase === "확산"
                ? "이미 확산"
                : null;
      const delay = propagation.find((t) => t.root === x.root && t.to === x.field);
      const gap =
        attention &&
        obs &&
        !obs.concentrated &&
        obs.rel[20] != null &&
        obs.rel[20] <= 0 &&
        (obs.press === true || obs.flow === true) &&
        !delay?.shared.length;
      const targetSessions =
        x.horizon === "growth"
          ? due > 180 * 86400000
            ? 252
            : 126
          : x.expected === "lead"
            ? 5
            : due > 31 * 86400000
              ? 63
              : 21;
      return {
        ...x,
        targetSessions,
        asOf: cut,
        why,
        observationId: obs?.id ?? null,
        basketVersion: obs?.basket ?? null,
        observed: obs?.phase ?? "미확인",
        metrics: obs,
        delay,
        pathVersions: paths.map((p) => p.map((e) => e.id)),
        chains: paths.map((p) => p.map((e) => e.to)),
        weights: [
          +active,
          +es.some((e) => e.buyer && e.counter),
          +!!gap,
          +(due >= 0 && due <= 93 * 86400000),
          +(x.horizon === "rotation"),
        ],
        tie: (es[0]?.observed ?? "") + x.root + x.field + x.horizon,
      };
    })
    .sort(order);
  const chosen = [];
  for (const x of rows)
    if (!x.why && !chosen.some((y) => y.field === x.field) && chosen.length < options.ecosystem.fieldSlots)
      chosen.push(x);
  return {
    fieldCalls: chosen,
    fieldTrace: rows,
    leaders: observations
      .filter((x) => x.lead)
      .sort((a, b) => b.rel[20] - a.rel[20])
      .slice(0, 5)
      .map((x) => x.name),
  };
}
