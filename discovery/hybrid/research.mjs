import { contract } from "./contracts.ts";
import { permitted, refused, shareReads, verify } from "./documents.mjs";
import {
  candidates,
  checkCompany,
  checkSection,
  filingAccess,
  filingDocument,
  sectionOf,
} from "./finance.mjs";
import { fromResearch, linked, proposed, withReview } from "./market/ideas.mjs";
import { indexClaims, reusable } from "./market/verification.mjs";
import { critique } from "./review.mjs";
import { search } from "./search.mjs";

export const researchIO = { search, checkCompany, checkSection, verify, critique };
const retryable = (c) =>
  c.claimId === "m1" && !c.eventOnly && c.proof?.status === "unavailable" && !refused(c.proof.reason);
// Refresh aliases in place and return only quotations that have not been checked yet.
function merge(claims, next) {
  const fresh = [];
  for (const c of next) {
    const old = claims.find((x) => x.claimId === c.claimId);
    if (old) {
      old.aliases = c.aliases;
      continue;
    }
    claims.push(c);
    fresh.push(c);
  }
  return fresh;
}
// Quotations of one address must come from one version of it. When saved and new readings
// differ, all of them are compared again with this investigation's one copy. If that is not
// possible, only the newest version keeps its result.
async function oneVersion(claims, check) {
  const groups = new Map();
  for (const c of claims) {
    // A filing section has its own digest. Its accession and file name already fix the version.
    if (!c.proof?.digest || c.proof.via || c.proof.status === "unavailable") continue;
    const id = c.url.split("#")[0];
    groups.set(id, [...(groups.get(id) ?? []), c]);
  }
  for (const list of groups.values()) {
    if (new Set(list.map((c) => c.proof.digest)).size < 2) continue;
    const newest = list.reduce((a, b) => (Date.parse(b.proof.checked) > Date.parse(a.proof.checked) ? b : a))
      .proof.digest;
    const again = await Promise.all(list.map((c) => check(c, newest)));
    const agreed = again.every((p) => p.digest && p.digest === again[0].digest);
    for (const [i, c] of list.entries())
      if (agreed) c.proof = again[i];
      else if (c.proof.digest !== newest)
        c.proof = {
          status: "unavailable",
          reason: "다른 판본",
          digest: c.proof.digest,
          checked: c.proof.checked,
        };
  }
}
export function failure(e) {
  const m = e.message ?? "";
  if (m === "daily budget") return "일일 조사 한도";
  if (m === "unsettled call") return "이전 사용량 확인 필요";
  if (m.startsWith("optional hold")) return "추가 조사 예산 보류";
  if (m.startsWith("not cached")) return "저장 응답 없음";
  if (m.endsWith(" authentication")) return "로그인 필요";
  if (m.endsWith(" quota")) return "사용 한도 소진";
  if (e.name === "TimeoutError" || m.includes("time limit")) return "시간 초과";
  return "";
}
// A section lookup that cannot confirm the same filing only explains why.
const located = (direct, found) =>
  found?.status === "match"
    ? { ...found, ...(refused(direct.reason) ? { reason: direct.reason } : {}) }
    : found
      ? { ...direct, section: found.reason }
      : direct;

export async function research(event, cut, online, io = researchIO, expansion = null, initial = null) {
  const rounds = [],
    claims = [],
    firms = [],
    gaps = [];
  const data = { event, cut, rounds, claims, firms, gaps, critic: null };
  if (expansion) data.expansion = { id: expansion.id, digest: expansion.digest };
  let extra = expansion?.task;
  let more = extra && (extra.questions.length || extra.pending.length);
  const deadline = Date.now() + 600000;
  if (event.day > cut) throw Error("future event");
  const seen = new Set();
  // One reader per investigation: several quotations are compared with one copy of a document.
  const read = shareReads();
  // The clock of this investigation decides what may be used. Evidence cannot vouch for its own time.
  const basis = new Date(Math.min(Date.now(), Date.parse(`${cut}T23:59:59.999Z`))).toISOString();
  let market = initial && { ...initial, eventOnly: !!initial.eventOnly || !permitted(initial.url) };
  if (initial) data.initial = initial;
  const index = () => indexClaims({ event, initial: market, rounds, cutoff: basis });
  claims.push(...index());
  if (initial?.quote && !claims.length) gaps.push("시장 근거 제외 · 기준 시각이나 사건·개정 불일치");
  const access = filingAccess(io.tauric);
  let sectionRefusal = "";
  const initialClaim = claims.find((c) => c.claimId === "m1" && !c.eventOnly && refused(c.proof?.reason));
  const initialDocument = initialClaim && filingDocument(initialClaim.url);
  let initialRefusal = initialDocument ? initialClaim.proof.reason : undefined;
  const verifyClaim = (c, version) => {
    // Only refusals from this investigation stop other documents on the same host.
    const doc = initialRefusal && filingDocument(c.url);
    if (
      doc &&
      doc.filer === initialDocument.filer &&
      doc.accession === initialDocument.accession &&
      doc.name === initialDocument.name
    )
      return {
        status: "unavailable",
        reason: initialRefusal.includes("추가 요청 중단")
          ? initialRefusal
          : `${initialRefusal} · 추가 요청 중단`,
      };
    return io.verify(c, online, undefined, cut, read, version);
  };
  async function finances(list, asOf) {
    const result = [];
    for (const f of list) {
      if (access.reason || sectionRefusal) break;
      result.push(await io.checkCompany(f, cut, online, asOf, access));
    }
    return result;
  }
  for (let i = 0; i < 2; i++) {
    const prior = rounds[0]?.answer;
    if (prior && !prior.question.trim() && !more) break;
    if (prior && more && !prior.question.trim() && io.allowAdditional && !io.allowAdditional()) {
      gaps.push("추가 질문 예산 보류");
      break;
    }
    try {
      rounds.push(await io.search(event, cut, online, prior, prior ? extra : undefined, reusable(claims)));
    } catch (e) {
      if (e.message === "Codex cancelled") throw e;
      const reason = failure(e) || "검색 또는 응답 실패";
      gaps.push(`${i ? "후속 조사" : "최초 조사"} · ${reason}`);
      break;
    }
    // A saved answer may be older than the market reading. That reading was not known to it.
    if (
      market &&
      claims[0]?.claimId === "m1" &&
      Date.parse(market.knownAt) > Date.parse(rounds[i].receipt.at)
    ) {
      claims.shift();
      initialRefusal = undefined;
      market = null;
      gaps.push("시장 근거 제외 · 조사 응답보다 늦은 자료");
    }
    const round = rounds[i].answer;
    const usesIdeas = Array.isArray(round.ideas);
    const documents = usesIdeas
      ? merge(claims, index())
      : round.claims.slice(0, 2).filter((c) => {
          const id = c.url.split("#")[0];
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        });
    // A market document that could not be read then gets one more attempt with this investigation.
    const again = usesIdeas && i === 0 ? claims.filter(retryable) : [];
    const packet = usesIdeas ? fromResearch(event, rounds, claims, rounds[i].receipt.at) : null;
    const requestFirms = usesIdeas ? proposed(fromResearch(event, [rounds[i]], claims, cut)) : round.firms;
    const fresh = (f) => !firms.some((x) => x.symbol === f.symbol);
    const newFirms = usesIdeas
      ? candidates(requestFirms.filter(fresh))
      : candidates(requestFirms).filter(fresh);
    const [companies, proofs] = await Promise.all([
      finances(newFirms, usesIdeas ? rounds[i].receipt.at : undefined),
      Promise.all([...documents, ...again].map((c) => verifyClaim(c))),
    ]);
    firms.push(...companies);
    const targets = [...documents, ...again];
    if (usesIdeas && initialRefusal?.startsWith("HTTP 403")) {
      const first = claims.find((c) => c.claimId === "m1" && c.proof?.status === "unavailable");
      if (first) {
        targets.push(first);
        proofs.push(first.proof);
      }
    }
    for (const [j, c] of targets.entries()) {
      const direct = proofs[j];
      let proof = direct;
      const blocked = /^HTTP 403\b/.test(direct.reason) && filingDocument(c.url);
      if (
        !c.eventOnly &&
        direct.status === "unavailable" &&
        (blocked || !refused(direct.reason)) &&
        Date.now() + 110000 < deadline
      ) {
        const symbols = packet?.ideas
          .filter((x) => ["candidate", "comparisonOnly", "lead"].includes(x.role) && linked(x, c))
          .map((x) => x.symbol);
        let target = c;
        // The market schema has no required locator. Never guess a section from the company.
        if (c.claimId === "m1" && !c.locator) {
          const locations = new Set(
            claims
              .filter(
                (x) =>
                  x.url.split("#")[0] === c.url.split("#")[0] && x.quote === c.quote && sectionOf(x.locator),
              )
              .map((x) => x.locator),
          );
          if (locations.size === 1) target = { ...c, locator: [...locations][0] };
          else if (!locations.size && /\bitem\s*\d+/i.test(c.observation))
            target = { ...c, locator: c.observation };
        }
        if (access.reason) sectionRefusal = `공시 항목 조회 거부 · ${access.reason}`;
        const found = sectionRefusal
          ? { status: "unavailable", reason: `${sectionRefusal} · 추가 요청 중단` }
          : await io.checkSection(target, firms, cut, online, access, symbols);
        if (found?.refused) sectionRefusal = found.reason;
        proof = located(direct, found);
      }
      if (usesIdeas) c.proof = proof;
      else claims.push({ ...c, round: i + 1, proof });
    }
    if (usesIdeas) {
      const time = Date.now() + 110000 < deadline;
      await oneVersion(claims, (c, version) => (time ? verifyClaim(c, version) : { status: "unavailable" }));
      // The provider opened or cited this address. That is a lead for display, never a text match.
      const cited = new Set(
        (rounds[i].receipt.citations ?? [])
          .filter((x) => x.kind !== "listed")
          .map((x) => x.url.split("#")[0]),
      );
      for (const c of documents) if (cited.has(c.url.split("#")[0])) c.cited = true;
    }
    if (!documents.length) gaps.push(`${i ? "후속" : "최초"} 조사에서 새 인용 없음`);
    if (i === 0 && io.expand && rounds[0].receipt.usage) {
      try {
        const plan = await io.expand(event, round);
        if (plan) {
          extra = plan.task;
          more = extra.questions.length || extra.pending.length;
          data.expansion = { id: plan.id, digest: plan.digest };
          if (plan.gaps.length) gaps.push("일부 기업 명부 미확인");
        }
      } catch {
        gaps.push("기업 명부 조회 보류");
      }
    }
    if (i === 0 && (round.question.trim() || more)) {
      if (!rounds[0].receipt.usage) {
        gaps.push("사용량 미집계로 후속 검색 생략");
        break;
      }
      if (Date.now() + 290000 > deadline) {
        gaps.push("시간 한도로 후속 검색 생략");
        break;
      }
    }
  }
  const at = rounds.at(-1)?.receipt?.at ?? cut;
  if (rounds.some((r) => Array.isArray(r.answer.ideas))) {
    data.selection = fromResearch(event, rounds, claims, at);
    if (rounds.every((r) => r.answer.ideas?.every((x) => Array.isArray(x.evidence))))
      data.contract = contract;
    data.firms = proposed(data.selection).map((f) => {
      const checked = firms.find((y) => y.symbol === f.symbol);
      return { ...(checked ?? { status: "lookup-deferred", values: null }), ...f };
    });
  }
  // A hypothesis without a readable source still deserves a logical rebuttal.
  const wanted = data.selection
    ? data.selection.ideas.length > 0
    : rounds.length && (claims.length || data.firms.length);
  let skipped = "";
  if (wanted && !(Date.now() + 60000 < deadline)) skipped = "시간 한도로 독립 반론 보류";
  else if (wanted)
    try {
      data.critic = await io.critique(data, online);
    } catch (e) {
      skipped = ["독립 반론 응답 없음", failure(e)].filter(Boolean).join(" · ");
    }
  if (skipped) gaps.push(skipped);
  if (data.selection) {
    data.selection = withReview(data.selection, claims, data.critic?.answer, at, skipped);
    if (data.firms.some((f) => f.status === "lookup-deferred"))
      gaps.push("조회 한도 · 미조회 기업 가설 보존");
  }
  return data;
}
