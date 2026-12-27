// A quote verifies text, not the economic attribution made by a model.
export function assessEvidence(idea, documents, cutoff) {
  const references = new Set(idea.refs);
  const evidence = [];
  for (const doc of documents) {
    if (idea.round && doc.round && idea.round !== doc.round) continue;
    if (!references.has(doc.url) || !/^https:\/\//.test(doc.url)) continue;
    if (doc.knownAt && !(Date.parse(doc.knownAt) <= Date.parse(cutoff))) continue;
    const scoped =
      doc.subject === idea.symbol && doc.product === idea.product && doc.horizon === idea.horizon;
    if (doc.subject && (!scoped || (!idea.product && doc.scope !== "company"))) continue;
    const match = doc.proof?.status === "match";
    evidence.push({
      url: doc.url,
      knownAt: doc.knownAt ?? cutoff,
      locator: doc.locator ?? "",
      quote: doc.quote ?? "",
      text: doc.proof?.status ?? "unavailable",
      scope: scoped ? doc.scope : "event",
      attributed: !!(scoped && match && ["company", "product", "transaction"].includes(doc.scope)),
      transaction: !!(scoped && match && doc.scope === "transaction" && doc.confirmed === true),
    });
  }
  const status = evidence.some((e) => e.transaction)
    ? "transaction"
    : evidence.some((e) => e.attributed)
      ? "attributed"
      : evidence.some((e) => e.text === "match")
        ? "eventOnly"
        : "unverified";
  return {
    status,
    evidence,
    question:
      status === "transaction"
        ? ""
        : idea.trigger || idea.invalid || "어떤 근거로 이 제품에 수요가 귀속되는가?",
  };
}
