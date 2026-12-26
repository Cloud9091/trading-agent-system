import { id } from "../memory/cases.mjs";
import { livePaths } from "./ecosystem.mjs";
export function assessEvidence(packet, graph, past) {
  return packet.cases.map((x) => {
    const paths = livePaths(graph, x.origin, x.theme, "rotation");
    const related = graph.edges.filter((e) => e.root === x.origin && e.to === x.theme);
    const docs = x.evidence.map((e) => ({
      url: e.url,
      status: e.proof?.status ?? "unavailable",
      claim: e.fact,
    }));
    const gap = past.questions.find(
      (q) =>
        q.symbol === x.symbol &&
        q.origin === x.origin &&
        q.product === x.product &&
        q.urls?.includes(x.sourceUrl),
    );
    const contradicted =
      gap?.verdict === "contradicted" && gap.proof === "match" && gap.urls?.includes(x.sourceUrl);
    const lost = graph.affected?.some((chain) =>
      related.some((e) => chain.includes(e.id) || chain.includes(e.prior)),
    );
    const broken = !paths.length && (lost || related.some((e) => e.state !== "open"));
    const state =
      contradicted || broken
        ? "review"
        : docs.some((e) => e.status === "match")
          ? "quote"
          : docs.some((e) => e.status === "headline")
            ? "headline"
            : "unverified";
    return {
      ...x,
      pathVersions: paths.map((p) => p.map((e) => e.id)),
      verification: { state, docs, event: x.eventProof?.status, gap },
      shortState: state === "review" ? "conflict" : x.shortState,
    };
  });
}
export function chooseFollowup(result) {
  const pool = [
    ...result.alerts,
    ...result.top,
    ...result.ranked.filter((x) => x.reason?.includes("제품") || x.reason?.includes("연결")),
    ...result.ranked.filter((x) => x.reason?.includes("추가 촉매")),
  ];
  for (const x of pool) {
    const question = x.comparison?.decisiveQuestion || x.next || x.invalid;
    if (!question || (x.verification?.state === "quote" && !x.changed)) continue;
    const urls = [...new Set([x.sourceUrl, ...x.evidence.map((e) => e.url)])].sort();
    const key = id([
      "gap",
      x.symbol,
      x.origin,
      x.product,
      question,
      urls,
      x.evidence.map((e) => e.fact).sort(),
    ]);
    if (x.verification?.gap?.key === key) continue;
    return [{ key, symbol: x.symbol, origin: x.origin, product: x.product, question, urls }];
  }
  const lead = result.leads?.find((x) => x.symbol && x.question && x.refs.length);
  if (lead) {
    const { symbol, eventKey: origin, premise: product, question, refs: urls } = lead;
    return [
      { key: id(["lead", symbol, origin, product, question, urls]), symbol, origin, product, question, urls },
    ];
  }
  return [];
}
