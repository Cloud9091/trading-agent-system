import { createHash } from "node:crypto";

const digest = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
// m1 and r1.c1 are names given by this application. A response cannot claim them for itself.
const plainKey = (s) => typeof s === "string" && /^[\w-]{1,24}$/.test(s) && !/^m\d+$/.test(s);
// The same words at another place, or read from another version, are another record.
const quoteId = (c) => JSON.stringify([c.url, c.locator ?? "", c.quote, c.proof?.digest ?? ""]);

// Bind short response keys to one event, round and quotation. A repeated quotation keeps
// its first record and gains an alias; a key used for two quotations points to nothing.
export function indexClaims({ event, revision = "new", initial = null, rounds = [], cutoff }) {
  const byQuote = new Map();
  function add(row) {
    const old = byQuote.get(quoteId(row));
    if (!old) byQuote.set(quoteId(row), { ...row, aliases: [] });
    else if (row.claimId !== old.claimId && !old.aliases.includes(row.claimId)) old.aliases.push(row.claimId);
  }
  const base = { event: event.url, revision };
  if (
    initial?.quote &&
    initial.revision === revision &&
    initial.source === event.url &&
    Date.parse(initial.knownAt) <= Date.parse(cutoff)
  )
    add({
      ...base,
      claimId: "m1",
      url: initial.url,
      locator: initial.locator ?? "",
      quote: initial.quote,
      observation: initial.observation ?? "",
      round: 0,
      knownAt: initial.knownAt,
      // A news report proves that the event was reported, not a supplier relationship.
      ...(initial.eventOnly ? { eventOnly: true } : {}),
      ...(initial.proof ? { proof: initial.proof } : {}),
    });
  for (const [i, { answer, receipt }] of rounds.entries()) {
    const owners = new Map();
    for (const c of answer.claims) owners.set(c.key, (owners.get(c.key) ?? new Set()).add(quoteId(c)));
    for (const [j, { key, ...c }] of answer.claims.entries()) {
      const usable = plainKey(key) && owners.get(key).size === 1;
      add({
        ...base,
        ...c,
        claimId: `r${i + 1}.${usable ? key : `#${j + 1}`}`,
        round: i + 1,
        knownAt: receipt?.at ?? cutoff,
      });
    }
  }
  return [...byQuote.values()];
}
// Bare names belong to the round that wrote them. Full names work from the same or a later round.
export function resolveKey(claims, key, round) {
  if (typeof key !== "string" || key.includes("#")) return null;
  const find = (id) => claims.find((c) => c.claimId === id || c.aliases?.includes(id));
  const own = find(`r${round}.${key}`);
  if (own) return own;
  const prior = /^r(\d+)\../.exec(key);
  return key === "m1" || (prior && Number(prior[1]) <= round) ? (find(key) ?? null) : null;
}
// What a later question may point to. A quotation that is absent from its document is not reusable.
export const reusable = (claims) =>
  claims
    .filter((c) => c.claimId && !c.claimId.includes("#") && c.proof?.status !== "not-found")
    .map((c) => ({
      key: c.claimId,
      url: c.url,
      fact: (c.observation ?? "").slice(0, 100),
      checked: c.proof?.status === "match",
    }));

// Versions and states that a saved judgment depends on. Retry clocks are deliberately absent.
export const evidenceState = (packet) =>
  packet.ideas
    .map((x) => [
      x.id,
      x.verification.status,
      x.verification.evidence
        .map((e) => [e.claimId ?? e.url, digest(e.quote), e.text, e.version ?? null, e.scope])
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    ])
    .sort((a, b) => a[0].localeCompare(b[0]));

// A quote verifies text, not the economic attribution made by a model.
export function assessEvidence(idea, documents, cutoff) {
  const references = new Set(idea.refs);
  const chosen = Array.isArray(idea.claimIds) ? new Set(idea.claimIds) : null;
  const evidence = [];
  for (const doc of documents) {
    if (chosen) {
      if (!chosen.has(doc.claimId)) continue;
      if (doc.event !== idea.eventId || doc.revision !== (idea.revision ?? "new")) continue;
      if (doc.revision === "withdrawal") continue;
    } else {
      // Records made before explicit keys keep their URL and round meaning.
      if (idea.round && doc.round && idea.round !== doc.round) continue;
      if (!references.has(doc.url)) continue;
    }
    if (!/^https:\/\//.test(doc.url)) continue;
    if (doc.knownAt && !(Date.parse(doc.knownAt) <= Date.parse(cutoff))) continue;
    const scoped =
      doc.subject === idea.symbol && doc.product === idea.product && doc.horizon === idea.horizon;
    if (doc.subject && (!scoped || (!idea.product && doc.scope !== "company"))) continue;
    const match = doc.proof?.status === "match";
    const direct = !!(scoped && match && !doc.eventOnly);
    evidence.push({
      url: doc.url,
      knownAt: doc.knownAt ?? cutoff,
      locator: doc.locator ?? "",
      quote: doc.quote ?? "",
      text: doc.proof?.status ?? "unavailable",
      scope: scoped && !doc.eventOnly ? doc.scope : "event",
      attributed: direct && ["company", "product", "transaction"].includes(doc.scope),
      transaction: direct && doc.scope === "transaction" && doc.confirmed === true,
      ...(doc.claimId
        ? {
            claimId: doc.claimId,
            observation: doc.observation ?? "",
            version: doc.proof?.digest ?? null,
            checked: doc.proof?.checked ?? null,
            ...(doc.proof?.reason ? { reason: doc.proof.reason } : {}),
          }
        : {}),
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
