import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";
export const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const source = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  source: z.enum(["nasa", "fed", "microsoft", "nvidia", "sec", "ir", "news"]),
  day: z.iso.date(),
  url: z.url({ protocol: /^https$/ }),
  title: z.string().min(1),
  summary: z.string(),
  instant: z.string().nullable(),
  digest: z.string().min(1),
  observed: z.string(),
  supersedes: z.string().optional(),
  origin: z.string().optional(),
  availableDay: z.iso.date().optional(),
});
export type Source = z.infer<typeof source>;
export const universe = readFileSync(new URL("../radar/universe.txt", import.meta.url), "utf8")
  .trim()
  .split(/\r?\n/)
  .filter((x) => x.startsWith("theme|"))
  .map((line) => {
    const [, id, name, members] = line.split("|");
    if (!id || !name || !members) throw Error("bad universe");
    return { id, name, members: members.split(" ") };
  });
// SIXG has no tape in the archived panel. Keep the research, never invent prices.
export const peers = universe
  .map((t) => t.id)
  .filter((id) => id !== "SIXG")
  .sort();
export const names = Object.fromEntries(universe.map((t) => [t.id, t.name]));
export type Rule = {
  key: string;
  match: RegExp;
  event: string;
  demand: string;
  target: string;
  via: string;
  counter: string;
  confirm: string;
  block?: RegExp;
};
export const rules: Rule[] = [
  {
    key: "compute",
    match:
      /ai factor(?:y|ies)|gigawatt|ai infrastructure|data cent(?:er|re)|ai supercomput|azure(?: and other cloud services)? revenue increased/i,
    event: "연산 인프라 확대",
    demand: "전력 접속 용량",
    target: "GRID",
    via: "변압기·배전망",
    counter: "기존 부지의 여유 용량이나 자체 발전으로 계통 증설을 피할 수 있다",
    confirm: "사업자가 외부 배전 설비를 발주",
  },
  {
    key: "capacity",
    match:
      /ai factor(?:y|ies)|gigawatt|data cent(?:er|re)|azure(?: and other cloud services)? revenue increased/i,
    event: "연산 시설 투자",
    demand: "시설 임차",
    target: "SRVR",
    via: "외부 데이터센터",
    counter: "직접 보유 시설에 설치하면 임대료 증가로 이어지지 않는다",
    confirm: "제3자 시설 장기 임대 계약 발표",
  },
  {
    key: "agents",
    match: /agentic|ai agents?|autonomous agents?/i,
    event: "에이전트 도입",
    demand: "권한·접근 통제",
    target: "CIBR",
    via: "기업 보안 지출",
    counter: "기존 클라우드 요금에 보안 기능이 포함되면 별도 매출이 없다",
    confirm: "신규 에이전트 보안 유료 계약 확인",
  },
  {
    key: "inference",
    match: /agentic|ai agents?|reasoning models?|inference platform/i,
    event: "추론 작업 확대",
    demand: "작업 조율·메모리",
    target: "SMH",
    via: "범용 연산 부품",
    counter: "전용 칩 최적화나 추론 단가 하락이 물량 증가를 상쇄할 수 있다",
    confirm: "서버 CPU 또는 메모리 주문 증가 확인",
  },
  {
    key: "robotics",
    match: /autonomous driving|self.driving|industrial robot|humanoid|physical ai|robotics/i,
    event: "현장 자동화",
    demand: "검사·동작 제어",
    target: "BOTZ",
    via: "자동화 장비",
    counter: "시연으로 끝나거나 안전 인증이 늦어질 수 있다",
    confirm: "상용 양산 라인 납품 개시",
  },
  {
    key: "wireless",
    match: /\b6G\b|\b5G\b|radio access network|AI-RAN|satellite relay|satellite communications/i,
    event: "통신망 도입",
    demand: "무선 송수신",
    target: "SIXG",
    via: "기지국·안테나",
    counter: "연구비만 배정되고 상용 장비 구매는 없을 수 있다",
    confirm: "기지국 장비 상용 발주",
  },
  {
    key: "health",
    match: /medical imaging|surgical|medical devices?|ultrasound/i,
    event: "의료 AI",
    demand: "의료 현장 적용",
    target: "IHI",
    via: "진단 장비",
    counter: "기존 장비 소프트웨어만 갱신해도 된다",
    confirm: "병원 장비 신규 구매 확인",
  },
  {
    key: "drug",
    match: /drug discovery|biopharma|drug development|biotech/i,
    event: "신약 개발 전산화",
    demand: "후보물질 검증",
    target: "XBI",
    via: "바이오 연구개발",
    counter: "모델 개선이 임상 성공률 상승을 보장하지 않는다",
    confirm: "후보물질 기술이전 계약 체결",
  },
  {
    key: "orbit",
    match: /\b(?:awards?|awarded|selects?|selected|contract|contracts|orders?)\b/i,
    event: "우주 사업 발주",
    demand: "궤도·달 임무",
    target: "UFO",
    via: "우주 발사·탑재체",
    counter: "단발성 연구 과제이거나 비상장 수주사만 수혜를 볼 수 있다",
    confirm: "상장 공급사의 후속 발주 또는 납품",
  },
  {
    key: "aerospace",
    match:
      /lunar lander|launch services|rocket engines?|moon base|spacecraft development|space station development/i,
    event: "우주 인프라 조달",
    demand: "추진·구조 부품",
    target: "ITA",
    via: "항공우주 하청",
    counter: "주계약자가 내부 제작하면 외부 부품 지출은 제한된다",
    confirm: "추진 또는 구조 부품 하청 계약 발표",
  },
  {
    key: "rates",
    match: /decided to lower the target range/i,
    event: "정책금리 인하",
    demand: "주택 금융 비용 하락",
    target: "XHB",
    via: "신규 주택 수요",
    counter: "장기 대출금리가 동반 하락하지 않으면 구입 여력은 그대로다",
    confirm: "모기지 금리 하락과 신규 주문 개선",
  },
  {
    key: "quantum",
    match: /quantum comput|quantum processor|quantum network/i,
    event: "양자 연산 투자",
    demand: "제어·접속 장치",
    target: "QTUM",
    via: "양자 장비",
    counter: "연구용 시제품 단계에 머물 수 있다",
    confirm: "연구소 외 고객의 반복 구매",
  },
];
const award = /\b(awards?|awarded|selected|selects?|contracts?|orders?)\b/i;
const mission =
  /lunar|moon|orbit|spacecraft|satellite|launch service|payload|space station|rocket|lander|artemis|mars mission/i;
const admin =
  /logistics support|custodial|janitorial|media advisory|invites media|sets coverage|to discuss|media briefing|coverage for|administrative|protective services|facilities maintenance/i;
export function classify(a: Source, library = rules) {
  const s = `${a.title} ${a.summary}`;
  if (
    a.supersedes ||
    /editor.s note|correction|retract|cancel(?:s|led)|terminated|withdraws|cut[s]? (?:capex|spending)|reduce[sd]? (?:the )?(?:need|demand)|decided to raise the target/i.test(
      s,
    )
  )
    return { kind: "recheck", routes: [] };
  if (admin.test(s)) return { kind: "ignore", routes: [] };
  const routes = library.filter((r) => {
    if (!r.match.test(s) || r.block?.test(s)) return false;
    if (r.key === "orbit" || r.key === "aerospace")
      return a.source === "nasa" && mission.test(s) && award.test(s);
    if (r.key === "rates") return a.source === "fed";
    if (a.source === "nasa" && !award.test(s)) return false;
    return true;
  });
  return { kind: routes.length ? "new" : "unmapped", routes };
}
// A mention is a lead, never proof of a customer relationship.
const companyNames: Record<string, string> = {
  "Rocket Lab": "RKLB",
  "Northrop Grumman": "NOC",
  "Intuitive Machines": "LUNR",
  "Lockheed Martin": "LMT",
  "Voyager Technologies": "VOYG",
  Eaton: "ETN",
  Hubbell: "HUBB",
  "Advanced Micro Devices": "AMD",
  Intel: "INTC",
  Microsoft: "MSFT",
  Amazon: "AMZN",
  Oracle: "ORCL",
  Vertiv: "VRT",
  "Astera Labs": "ALAB",
  CrowdStrike: "CRWD",
  "Palo Alto Networks": "PANW",
  Marvell: "MRVL",
  Micron: "MU",
  Broadcom: "AVGO",
  "Arm Holdings": "ARM",
  "Dell Technologies": "DELL",
};
export function candidates(a: Source, r: Rule) {
  const raw = `${a.title} ${a.summary}`;
  const explicit = Object.entries(companyNames)
    .filter(([name]) => new RegExp(`\\b${name}\\b`, "i").test(raw))
    .map(([, symbol]) => symbol);
  const extra: Record<string, string[]> = {
    inference: ["INTC", "MRVL", "ALAB"],
    compute: ["VRT"],
    orbit: ["VOYG"],
    agents: ["TENB"],
  };
  const members = universe.find((x) => x.id === r.target)?.members ?? [];
  return [...new Set([...explicit, ...members, ...(extra[r.key] ?? [])])].map((ticker) => ({
    ticker,
    role: explicit.includes(ticker) ? "발표 언급" : members.includes(ticker) ? "분야 비교사" : "목록 밖 조사",
    eligible: false,
    reason: "사업 귀속·희석·현금·유동성 미검증",
  }));
}
export type Evidence = {
  exposure: boolean;
  dilutionVerified: boolean;
  runwayDays: number;
  catalystDays: number;
  liquid: boolean;
  customerRiskChecked: boolean;
  debtChecked: boolean;
  priced: "unknown" | "low" | "spreading" | "crowded";
};
export function eligible(e?: Evidence) {
  return (
    !!e &&
    e.priced === "low" &&
    e.exposure &&
    e.dilutionVerified &&
    e.runwayDays > e.catalystDays &&
    e.liquid &&
    e.customerRiskChecked &&
    e.debtChecked
  );
}
export function priceState(price: number | null, mentions: number | null, estimates: number | null) {
  const v = [price, mentions, estimates];
  if (v.some((x) => x === null || !Number.isFinite(x) || x < 0 || x > 1)) return "unknown";
  if (v.filter((x) => Number(x) >= 0.8).length >= 2) return "crowded";
  return Number(price) < 0.5 && Number(mentions) < 0.5 ? "low" : "spreading";
}
