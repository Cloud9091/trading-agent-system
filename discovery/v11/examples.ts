// Independently sourced, direct commercial observations. No rights to redistribute raw releases.
import { hash } from "../domain.ts";
import type { Proof } from "./logic.ts";
import { observation } from "./types.ts";

const examples = [
  {
    issuer: "GLW",
    group: "데이터센터 광섬유·케이블",
    tags: ["다년 공급 계약", "생산능력 확장 계획", "주요 고객 참여", "계약 상한은 매출 보장 아님"],
    day: "2026-01-27",
    url: "https://www.corning.com/worldwide/en/about-us/news-events/news-releases/2026/01/corning-and-meta-announce-multiyear-up-to-6-billion-agreement-to-accelerate-us-data-center-buildout.html",
    metric: "다년 계약 상한",
    axis: "market",
    now: 6000000000,
  },
  {
    issuer: "CRM",
    group: "기업용 에이전트 서비스",
    tags: ["연간 반복매출 발표", "작업 단위 이용 실적", "재구매율 미확인"],
    day: "2026-05-27",
    url: "https://investor.salesforce.com/news/news-details/2026/Salesforce-Delivers-Record-First-Quarter-Fiscal-2027-Results/default.aspx",
    metric: "기업 발표 반복매출 하한",
    axis: "adoption",
    now: 1000000000,
  },
];
export const checks = examples.map((x) =>
  observation.parse({
    id: `example-${x.issuer}`,
    issuer: x.issuer,
    day: x.day,
    observed: "2026-12-22",
    origin: x.url,
    group: x.group,
    tags: x.tags,
    feed: "external",
    rights: "derived",
    url: x.url,
    digest: hash(x),
    baselineSource: null,
    supersedes: null,
    facts: [
      {
        metric: x.metric,
        unit: "USD",
        basis: "previous",
        axis: x.axis,
        now: x.now,
        prior: null,
        baselineAsOf: null,
      },
    ],
  }),
);
export const direct: Proof[] = checks.flatMap((x) => {
  const scopes: Proof["scope"][] =
    x.issuer === "GLW" ? ["buyer", "purchase", "capacity", "exposure"] : ["exposure"];
  return scopes.map((scope) => ({
    id: `${x.id}-${scope}`,
    issuer: String(x.issuer),
    scope,
    observation: x.id,
    role: "supplier" as const,
    path: "external" as const,
    ref: x.url,
    direct: true,
    origin: x.url,
    retracts: null,
    day: x.day,
  }));
});
