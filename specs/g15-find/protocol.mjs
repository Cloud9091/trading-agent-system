import { readFileSync } from "node:fs";
import { z } from "zod";
import { ecosystem } from "../../discovery/hybrid/contracts.ts";
import { publicQuestions } from "../../discovery/hybrid/market/expand.mjs";
import { withRoles } from "../../discovery/hybrid/market/policy.mjs";
import { ticker } from "../../discovery/hybrid/market/prices.mjs";
import { attributedMarket, request } from "../../discovery/hybrid/market/scan.mjs";
import { indexClaims, reusable } from "../../discovery/hybrid/market/verification.mjs";
import { filterNews } from "../../discovery/hybrid/market/view.mjs";
import { researchRequest } from "../../discovery/hybrid/search.mjs";

const design = readFileSync(new URL("../../docs/investing/g15-find/design.ko.md", import.meta.url), "utf8");
export const buyer = design.match(/^> (추가 경로는 돈을 내는 쪽.+)$/m)[1];
const extra = design.match(/이전 두 탐색에 나온 사건[^\n]+?채우지 않는다\./)[0];

// scan() also reads settings, pulses and memo. Mirror just its empty-history catalog request.
export function market(cut) {
  const instructions = readFileSync(
    new URL("../../discovery/hybrid/prompts/market.ko.md", import.meta.url),
    "utf8",
  )
    .split("<!-- optional-ecosystem -->")[1]
    .replace("웹과 도구는 사용하지 않는다.", "추가 검색은 하지 않는다.");
  const base =
    request(cut, null) +
    "\n독립 분석이다. SNS·개인 블로그·커뮤니티와 그 인용·재전송을 제외하고 공식 원문과 공개 보도에서 직접 발굴한다." +
    (new Date(cut).getUTCDay() === 1
      ? "\n주간 점검일이다. 지난주에 빠진 산업, 미정·연기 일정과 신규 촉매를 확인하고 1~3개월 및 3~12개월의 관찰 우선순위를 다시 정한다."
      : "");
  return {
    request:
      withRoles(base) +
      "\n시장 조사에서는 firms 대신 ideas를 쓰고 sourceUrl은 반드시 news의 사건 원문을 가리킨다. comparisons에서 eventId는 news.eventKey, left와 right는 두 기업 코드다. 같은 구매자·사업·항목·시기를 두고 한 곳만 선정될 때만 exclusive로 적는다. 다른 지출이거나 복수 수혜가 가능하면 둘 다 보존한다." +
      "\n독립 탐색을 마친 뒤 discovery 사건에만 paths를 작성한다. sourceUrl은 news의 동일 URL이다. " +
      instructions +
      "\n" +
      extra,
    shape: attributedMarket.extend({ paths: z.array(ecosystem.extend({ sourceUrl: z.string() })) }),
  };
}

function previous(x) {
  const t = [x.url, x.headline, x.fact, x.quote, x.eventKey, ...x.symbols].join(" ").normalize("NFKC");
  if (
    /0001140361-26-048913|000114036126048913/.test(t) ||
    (/vistra|비스\s*트라|\bVST\b/i.test(t) && /amazon|아마존|\bAMZN\b|원전|원자력|nuclear/i.test(t))
  )
    return "Vistra";
  if (
    /zenddmya|anito[- ]?cel|anitocabtagene/i.test(t) ||
    (/gilead|길리어드|길리아드|\bGILD\b/i.test(t) && /myeloma|골수종/i.test(t))
  )
    return "Gilead";
  if (
    /mineralys|미네랄리스|미너럴리스|\bMLYS\b|lorundrostat/i.test(t) &&
    /hypertension|blood.pressure|고혈압|혈압|lorundrostat/i.test(t)
  )
    return "Mineralys";
  return "";
}
export function select(scan, cut) {
  const main = [],
    weak = [],
    excluded = [];
  for (const x of filterNews(scan.news, cut)) {
    const reason = previous(x);
    if (reason) excluded.push({ url: x.url, reason });
    else if (x.revision === "new") (x.route === "discovery" ? main : weak).push(x);
  }
  return { main: main.slice(0, 3), weak: weak.slice(0, 1), excluded };
}
export const symbolOf = (s) =>
  s
    .normalize("NFKC")
    .trim()
    .toUpperCase()
    .replace(/^(NASDAQ:|NYSE:|\$)/, "")
    .replace(".", "-");
export function incident(row, i) {
  return {
    id: `market-${i + 1}`,
    day: row.date,
    url: row.url,
    event: [row.headline, row.fact].join(" ").slice(0, 700),
  };
}
export const firstRequest = (event, cut) => researchRequest(event, cut, undefined, true);
export function followups(scan, row, event, first, cut) {
  const { answer } = first;
  const original = scan.news.find((x) => x.url === row.url && x.eventKey === row.eventKey);
  const names = [
    ...(original?.symbols ?? row.symbols),
    ...[...scan.ideas, ...answer.ideas, ...answer.firms].map((x) => x.symbol),
  ];
  const mentioned =
    [row.headline, row.fact]
      .join(" ")
      .normalize("NFKC")
      .match(/\b[A-Z]{1,5}(?:[.-][A-Z])?\b/g) ?? [];
  const known = [...new Set([...names, ...mentioned].map(symbolOf).filter(ticker))];
  const branches = scan.paths.find((x) => x.sourceUrl === row.url)?.branches ?? [];
  const questions = publicQuestions(
    branches.map((b) => ({
      ...b,
      companies: b.companies.map((c) => ({ ...c, symbol: symbolOf(c.symbol) })),
    })),
    known,
  );
  const sources = reusable(indexClaims({ event, rounds: [first], cutoff: first.receipt.at }));
  // researchRequest applies addQuestions to the unchanged first answer on the company path.
  function build(prior, task) {
    const result = researchRequest(event, cut, prior, true, task, sources);
    result.request +=
      "\n이미 나온 기업 " +
      JSON.stringify(known) +
      ". 새 기업은 이 목록과 사건의 제목·사실에 나온 기업 밖에서만 찾는다.";
    return result;
  }
  return {
    known,
    questions,
    A: build(answer, { questions, pending: [] }),
    B: build({ ...answer, question: `${answer.question}\n${buyer}` }),
  };
}
