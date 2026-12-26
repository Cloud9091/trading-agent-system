import { digest, type Fact } from "./evidence.ts";
// Analyst-coded primary releases. Tag the specific commercial link only, never a thesis or earnings.
export const originals: Fact[] = [
  digest({
    subject: "product:optical fiber",
    issuer: "GLW",
    relation: "orders",
    polarity: "supports",
    origin: "corning-2026-q1",
    url: "https://investor.corning.com/news-and-events/news/news-details/2026/Corning-Announces-Strong-First-Quarter-2026-Financial-Results-1/default.aspx",
    available: "2026-04-29T04:00:00Z",
    observed: "2026-12-23T01:23:57Z",
    expiry: "2027-04-29T04:00:00Z",
    detail: "코닝이 1분기 실적 발표에서 대형 클라우드 사업자 두 곳과 추가 계약을 체결했다고 밝혔다.",
    direct: true,
    replaces: null,
    window: "both",
  }),
  digest({
    subject: "product:optical fiber",
    issuer: "GLW",
    relation: "orders",
    polarity: "supports",
    origin: "att-corning-20260929",
    url: "https://about.att.com/story/2026/att-corning-engineer-connected-world.html",
    available: "2026-09-30T04:00:00Z",
    observed: "2026-12-23T01:23:57Z",
    expiry: "2027-09-30T04:00:00Z",
    detail:
      "AT&T가 코닝과 다년 광섬유·케이블 공급 계약을 발표했다. 통신망용이므로 데이터센터 발주와 구분한다.",
    direct: true,
    replaces: null,
    window: "both",
  }),
];
