import { createHash } from "node:crypto";
import { ticker } from "./prices.mjs";
import { assessEvidence, resolveKey } from "./verification.mjs";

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
    if (old && x.round) {
      // A later round may revise a hypothesis. Keep what was found first and why it changed.
      x.first = old.first ?? { round: old.round, at: old.foundAt ?? null };
      const { round, role, surprise, capture, reason, refs, claimIds } = old;
      x.history = [...(old.history ?? []), { round, role, surprise, capture, reason, refs, claimIds }];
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
export function fromResearch(event, rounds, claims, cutoff, revision = "new") {
  const rows = rounds.flatMap(({ answer, receipt }, i) =>
    (answer.ideas ?? []).map((x) => {
      const row = { ...x, eventId: event.url, round: i + 1 };
      if (!Array.isArray(x.evidence)) return row;
      const found = x.evidence.map((key) => resolveKey(claims, key, i + 1));
      return {
        ...row,
        revision,
        foundAt: receipt?.at ?? null,
        claimIds: [...new Set(found.filter(Boolean).map((c) => c.claimId))],
        badEvidence: x.evidence.filter((_, j) => !found[j]),
      };
    }),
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

// Short names exist only inside one critique request. The same order builds and reads them.
export function reviewKeys(packet, claims) {
  const quotes = new Map();
  for (const c of claims) {
    // Indexed records are already distinct by place and version. Older ones have only the text.
    const id = c.claimId ?? JSON.stringify([c.url, c.quote]);
    if (c.proof?.status === "match" && !quotes.has(id)) quotes.set(id, c);
  }
  return {
    ideas: new Map(packet.ideas.map((x, i) => [`h${i + 1}`, x])),
    quotes: new Map([...quotes.values()].map((c, i) => [`e${i + 1}`, c])),
  };
}
const sameQuote = (a, b) => a.url === b.url && a.quote === b.quote;
// Legacy records have no explicit link, so they keep the URL and round meaning.
export const linked = (idea, claim) =>
  Array.isArray(idea.claimIds)
    ? idea.claimIds.includes(claim.claimId)
    : claim.round === idea.round && idea.refs.includes(claim.url);
const held = (row) => /^\s*판단 유보/.test(row.counter) || (!row.counter.trim() && !!row.hold?.trim());

// Every input hypothesis keeps a row. The reviewer must select an exact checked quotation
// and one specific hypothesis; a bad quotation loses that link but not the rebuttal.
// Each row has exactly one state, so the states always add up to the total. The names are
// those of specs/g15-review/score.mjs.
export function withReview(packet, claims, critic, cutoff, skipped = "") {
  const keys = reviewKeys(packet, claims);
  const byId = new Map(packet.ideas.map((x) => [x.id, x]));
  const rows = new Map(packet.ideas.map((x) => [x.id, []]));
  const stats = {
    total: packet.ideas.length,
    reviewed: 0,
    noNext: 0,
    held: 0,
    notRun: 0,
    missing: 0,
    conflict: 0,
    empty: 0,
    unknownIds: 0,
    duplicates: 0,
    badQuotes: 0,
    unlinkedQuotes: 0,
    malformed: critic?.malformed ?? 0,
    repeated: 0,
  };
  for (const row of critic?.checks ?? []) {
    const item = keys.ideas.get(row.id) ?? byId.get(row.id);
    if (!item) {
      stats.unknownIds++;
      continue;
    }
    const list = rows.get(item.id);
    const { id, ...content } = row;
    if (list.length) stats.duplicates++;
    if (!list.some((x) => digest(x) === digest(content))) list.push(content);
  }
  const docs = [];
  function judge(item) {
    const list = rows.get(item.id);
    if (!critic) return { status: "notRun", reason: skipped || "독립 반론 미실시" };
    if (!list.length) return { status: "missing", reason: "응답에 이 가설이 없음" };
    if (list.length > 1) return { status: "conflict", reason: "서로 다른 중복 응답" };
    const [row] = list;
    for (const ref of row.evidence ?? []) {
      const same = [...keys.quotes.values()].filter((c) => sameQuote(c, ref));
      const quoted = ref.key ? keys.quotes.get(ref.key) : (same.find((c) => linked(item, c)) ?? same[0]);
      if (!quoted) {
        stats.badQuotes++;
        continue;
      }
      const doc = claims.find(
        (c) => (quoted.claimId ? c.claimId === quoted.claimId : sameQuote(c, quoted)) && linked(item, c),
      );
      if (!doc || doc.eventOnly) {
        stats.unlinkedQuotes++;
        continue;
      }
      docs.push({
        ...doc,
        subject: item.symbol,
        product: item.product,
        horizon: item.horizon,
        scope: ref.scope,
      });
    }
    if (held(row))
      return { status: "held", reason: (row.hold?.trim() || row.counter).trim(), next: row.next };
    if (!row.counter.trim()) return { status: "empty", reason: "반론 문장이 비어 있음", next: row.next };
    if (!row.next.trim()) return { status: "noNext", reason: "확인 사항 미기재", counter: row.counter };
    return { status: "reviewed", counter: row.counter, next: row.next };
  }
  const states = new Map(packet.ideas.map((x) => [x.id, judge(x)]));
  const texts = [];
  for (const s of states.values()) {
    stats[s.status]++;
    if (s.counter) texts.push(normalize(s.counter));
  }
  stats.repeated = texts.length - new Set(texts).size;
  const out = classifyIdeas(
    packet.ideas.map((x) => {
      const { counter, ...state } = states.get(x.id);
      return {
        ...x,
        review: state.status === "reviewed" ? { counter, next: state.next } : null,
        // An incomplete rebuttal stays readable without counting as a finished review.
        reviewState: state.status === "noNext" ? { ...state, counter } : state,
      };
    }),
    [...claims, ...docs],
    cutoff,
  );
  return { ...out, reviewStats: stats };
}
