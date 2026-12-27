import { fromResearch, proposed, withReview } from "./market/ideas.mjs";
import { verify } from "./documents.mjs";
import { candidates, checkCompany, checkSection } from "./finance.mjs";
import { critique } from "./review.mjs";
import { search } from "./search.mjs";

export const researchIO = { search, checkCompany, checkSection, verify, critique };
export async function research(event, cut, online, io = researchIO, expansion = null) {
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
  for (let i = 0; i < 2; i++) {
    const prior = rounds[0]?.answer;
    if (prior && !prior.question.trim() && !more) break;
    if (prior && more && !prior.question.trim() && io.allowAdditional && !io.allowAdditional()) {
      gaps.push("추가 질문 예산 보류");
      break;
    }
    try {
      rounds.push(await io.search(event, cut, online, prior, prior ? extra : undefined));
    } catch (e) {
      if (e.message === "Codex cancelled") throw e;
      const reason =
        e.message === "daily budget"
          ? "일일 조사 한도"
          : e.message === "unsettled call"
            ? "이전 사용량 확인 필요"
            : e.message.startsWith("not cached")
              ? "저장 응답 없음"
              : e.message.endsWith(" authentication")
                ? "로그인 필요"
                : e.message.endsWith(" quota")
                  ? "사용 한도 소진"
                  : e.name === "TimeoutError" || e.message.includes("time limit")
                    ? "시간 초과"
                    : "검색 또는 응답 실패";
      gaps.push(`${i ? "후속 조사" : "최초 조사"} · ${reason}`);
      break;
    }
    const round = rounds[i].answer;
    const documents = round.claims.slice(0, 2).filter((c) => {
      const id = Array.isArray(round.ideas)
        ? JSON.stringify([c.url, c.locator, c.quote])
        : c.url.split("#")[0];
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    const usesIdeas = Array.isArray(round.ideas);
    const requestFirms = usesIdeas ? proposed(fromResearch(event, [rounds[i]], claims, cut)) : round.firms;
    const fresh = (f) => !firms.some((x) => x.symbol === f.symbol);
    const newFirms = usesIdeas
      ? candidates(requestFirms.filter(fresh))
      : candidates(requestFirms).filter(fresh);
    const [companies, proofs] = await Promise.all([
      Promise.all(
        newFirms.map((f) => io.checkCompany(f, cut, online, usesIdeas ? rounds[i].receipt.at : undefined)),
      ),
      Promise.all(documents.map((c) => io.verify(c, online, undefined, cut))),
    ]);
    firms.push(...companies);
    for (const [j, c] of documents.entries()) {
      const direct = proofs[j];
      const proof =
        direct.status === "unavailable" && Date.now() + 110000 < deadline
          ? ((await io.checkSection(c, firms, cut, online)) ?? direct)
          : direct;
      claims.push({
        ...c,
        round: i + 1,
        proof,
        ...(usesIdeas ? { knownAt: rounds[i].receipt.at ?? cut } : {}),
      });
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
    data.firms = proposed(data.selection).map((f) => {
      const checked = firms.find((y) => y.symbol === f.symbol);
      return { ...(checked ?? { status: "lookup-deferred", values: null }), ...f };
    });
  }
  if (rounds.length && (claims.length || data.firms.length) && Date.now() + 60000 < deadline) {
    try {
      data.critic = await io.critique(data, online);
    } catch {
      gaps.push("독립 반론 응답 없음");
    }
  }
  if (data.selection) {
    data.selection = withReview(data.selection, claims, data.critic?.answer, at);
    if (data.firms.some((f) => f.status === "lookup-deferred"))
      gaps.push("조회 한도 · 미조회 기업 가설 보존");
  }
  return data;
}
