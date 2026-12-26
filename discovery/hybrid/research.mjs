import { verify } from "./documents.mjs";
import { candidates, checkCompany, checkSection } from "./finance.mjs";
import { companyReview, critique } from "./review.mjs";
import { search } from "./search.mjs";

// First-pass discovery shares one market research result. No per-company model calls.
export function discoveredFirms(rows) {
  const unique = new Map();
  for (const row of rows)
    for (const firm of candidates([row])) {
      if (!unique.has(firm.symbol)) unique.set(firm.symbol, firm);
    }
  return [...unique.values()];
}
export async function research(
  event,
  cut,
  online,
  io = { search, checkCompany, checkSection, verify, critique },
) {
  const rounds = [],
    claims = [],
    firms = [],
    gaps = [];
  const data = { event, cut, rounds, claims, firms, gaps, critic: null };
  const deadline = Date.now() + 600000;
  if (event.day > cut) throw Error("future event");
  const seen = new Set();
  for (let i = 0; i < 2; i++) {
    const prior = rounds[0]?.answer;
    if (prior && !prior.question.trim()) break;
    try {
      rounds.push(await io.search(event, cut, online, prior));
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
      const id = c.url.split("#")[0];
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    const newFirms = candidates(round.firms).filter((f) => !firms.some((x) => x.symbol === f.symbol));
    const [companies, proofs] = await Promise.all([
      Promise.all(newFirms.map((f) => io.checkCompany(f, cut, online))),
      Promise.all(documents.map((c) => io.verify(c, online, undefined, cut))),
    ]);
    firms.push(...companies);
    for (const [j, c] of documents.entries()) {
      const direct = proofs[j];
      const proof =
        direct.status === "unavailable" && Date.now() + 110000 < deadline
          ? ((await io.checkSection(c, firms, cut, online)) ?? direct)
          : direct;
      claims.push({ ...c, round: i + 1, proof });
    }
    if (!documents.length) gaps.push(`${i ? "후속" : "최초"} 조사에서 새 인용 없음`);
    if (i === 0 && round.question.trim()) {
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
  if (rounds.length && (claims.length || firms.length) && Date.now() + 60000 < deadline) {
    try {
      data.critic = await io.critique(data, online);
    } catch {
      gaps.push("독립 반론 응답 없음");
    }
  }
  const first = rounds[0]?.answer;
  if (first)
    data.companies = firms.map((f) => {
      const c = {
        symbol: f.symbol,
        product: f.keyword,
        role: f.role,
        chain: first.mechanism,
        rotation: first.rotation,
        growth: first.growth,
        question: first.question,
        counter: first.competing,
        invalid: first.invalid,
        next: data.critic?.answer.next,
        evidence: claims.map(({ url, proof, observation }) => ({ url, proof, fact: observation })),
      };
      return { ...c, review: companyReview(c, data.critic?.answer) };
    });
  return data;
}
