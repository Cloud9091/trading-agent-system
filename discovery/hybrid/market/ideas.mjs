import { createHash } from "node:crypto";
import { ticker } from "./prices.mjs";
import { assessEvidence } from "./verification.mjs";
const digest = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
const normalize = (s) => (s ?? "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
export const identity = (x) =>
  digest([x.eventId || x.sourceUrl, x.cycle ?? "", x.symbol || x.reason, normalize(x.product), x.horizon]);
// Preserve parallel product hypotheses. Deduping by ticker belongs to finance only.
export function compareEvent(subject, universe) {
  const alternatives = universe.filter(
    (y) =>
      y.eventId === subject.eventId &&
      y.horizon === subject.horizon &&
      y.symbol !== subject.symbol &&
      (y.symbol === subject.rival || y.rival === subject.symbol || y.role === "comparisonOnly"),
  );
  return {
    id: subject.id,
    rival: subject.rival,
    alternatives: alternatives.map((x) => ({ id: x.id, symbol: x.symbol, role: x.role, reason: x.reason })),
  };
}
export function classifyIdeas(rows, docs = [], cutoff, comparisons = []) {
  const seen = new Map();
  for (const raw of rows) {
    const x = {
      ...raw,
      symbol: raw.symbol.trim().toUpperCase(),
      product: raw.product.trim(),
      refs: raw.refs ?? [],
    };
    // Financing and supply-overhang catalysts may be issuer-wide, with no product.
    // Do not invent a search keyword or allow an unassigned order to qualify.
    x.basis = x.product ? "product" : "issuer";
    const issuerCase =
      !x.product &&
      ["event", "company"].includes(x.scope) &&
      !!x.trigger?.trim() &&
      !!x.invalid?.trim() &&
      !!x.reason?.trim();
    x.id = identity(x);
    if (
      x.role === "candidate" &&
      (!ticker(x.symbol) ||
        (!x.product && !issuerCase) ||
        !x.capture.trim() ||
        !x.surprise.trim() ||
        !x.eventId)
    ) {
      x.role = "lead";
      x.reason = "기업·제품·변화 연결 확인 대기";
    }
    if (x.role === "candidate" && x.withdrawn) {
      x.role = "rejected";
      x.reason = "원천 철회";
    }
    x.verification = assessEvidence(x, docs, cutoff);
    const old = seen.get(x.id);
    if (old && old.round === x.round && old.role !== x.role) {
      x.role = "lead";
      x.reason = "같은 근거의 역할 충돌";
    }
    seen.set(x.id, x);
  }
  // A rival may be comparison-only. No suppression solely by customer or field.
  for (const x of seen.values()) {
    if (x.role !== "candidate") continue;
    const votes = comparisons.filter(
      (c) =>
        c.eventId === x.eventId &&
        c.horizon === x.horizon &&
        c.left === x.symbol &&
        c.product === x.product &&
        c.relation === "exclusive" &&
        c.buyer &&
        c.project &&
        c.spend &&
        c.window &&
        c.difference &&
        c.refs?.some((r) => x.refs.includes(r)) &&
        [...seen.values()].some(
          (y) =>
            y.symbol === c.right &&
            y.symbol !== x.symbol &&
            y.eventId === x.eventId &&
            y.horizon === x.horizon,
        ),
    );
    if (votes.length && votes.every((c) => c.preference === "right")) {
      x.role = "comparisonOnly";
      x.reason = votes[0].difference;
    }
  }
  const ideas = [...seen.values()];
  const candidates = ideas.filter((x) => x.role === "candidate" && x.horizon === "rotation");
  const growth = ideas.filter((x) => x.role === "candidate" && x.horizon === "growth");
  const review = ideas.filter((x) => ["candidate", "lead"].includes(x.role) && x.verification.question);
  const comparisonsByIdea = ideas.map((x) => compareEvent(x, ideas));
  return {
    ideas,
    comparisons: comparisonsByIdea,
    candidates,
    growth,
    primary: candidates[0] ?? null,
    followups: review.map((x) => ({
      id: digest([x.id, x.verification.question, x.verification.evidence]),
      idea: x.id,
      question: x.verification.question,
      due: x.due,
    })),
  };
}
export function fromResearch(event, rounds, claims, cutoff) {
  const rows = rounds.flatMap(({ answer }, i) =>
    (answer.ideas ?? []).map((x) => ({ ...x, eventId: event.url, round: i + 1 })),
  );
  return classifyIdeas(rows, claims, cutoff);
}
export function fromScan(answer, news, cutoff) {
  const rows = (answer.ideas ?? answer.companies ?? []).map((x) => {
    const src = news.find((n) => n.url === x.sourceUrl);
    return {
      ...x,
      eventId: src?.eventKey || src?.url || "",
      withdrawn: src?.revision === "withdrawal",
      horizon: x.horizon ?? "rotation",
      role: x.role ?? "lead",
      capture: x.capture ?? x.chain ?? "",
      surprise: x.surprise ?? x.change ?? "",
      reason: x.reason ?? "기존 기록 · 역할 미분류",
      trigger: x.trigger ?? x.next,
      refs: x.refs ?? x.evidence?.map((e) => e.url) ?? [],
    };
  });
  return classifyIdeas(rows, news, cutoff, answer.comparisons);
}
export function proposed(packet) {
  return packet.candidates.map((x) => ({
    symbol: x.symbol,
    keyword: x.product,
    role: x.capture,
    ideaId: x.id,
  }));
}
export function representative(packet) {
  const x = packet.primary;
  if (!x) return null;
  return {
    lead: x.symbol + " · " + (x.product || "기업 전체"),
    chain: x.capture,
    rotation: x.trigger,
    growth:
      packet.growth.find((y) => y.symbol === x.symbol && y.product === x.product)?.capture ??
      "별도 근거 미확인",
    invalid: x.invalid,
    sourceUrl: x.sourceUrl,
  };
}

// The independent reviewer must identify an exact checked quotation and one specific hypothesis.
export function withReview(packet, claims, critic, cutoff) {
  const docs = [];
  const checks = new Map();
  for (const row of critic?.checks ?? []) {
    const item = packet.ideas.find((x) => x.id === row.id);
    if (!item || checks.has(row.id) || !row.counter.trim()) continue;
    checks.set(row.id, row);
    for (const ref of row.evidence) {
      const doc = claims.find(
        (c) =>
          c.url === ref.url && c.quote === ref.quote && c.proof.status === "match" && c.round === item.round,
      );
      if (!doc || !item.refs.includes(ref.url)) continue;
      docs.push({
        ...doc,
        subject: item.symbol,
        product: item.product,
        horizon: item.horizon,
        scope: ref.scope,
      });
    }
  }
  return classifyIdeas(
    packet.ideas.map((x) => {
      const r = checks.get(x.id);
      return { ...x, review: r ? { counter: r.counter, next: r.next } : null };
    }),
    [...claims, ...docs],
    cutoff,
  );
}
