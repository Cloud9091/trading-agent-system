import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { reviewNotes } from "./assessment.ts";
import { hash, names } from "./domain.ts";
import { evaluate } from "./evaluate.ts";
import { audit, dir, gaps, id, parent, policy, research, tape } from "./read.ts";
import { project } from "./store.ts";
import { classifyScope, verify } from "./verification.ts";

process.umask(0o077);
const score = evaluate(research, tape, policy.windows);
const input = (name: string) => new URL(name, dir);
const load = (name: string) => (existsSync(input(name)) ? JSON.parse(readFileSync(input(name), "utf8")) : []);
const sample = load("audit.json") as { cycle: string; id: string }[];
if (hash(sample.map((r) => r.cycle)) !== hash(audit)) throw Error("audit selection changed");
const receipts = load("corroboration.json") as {
  id: string;
  day: string;
  symbol: string;
  filings?: { url: string; form: string; at: string }[];
  newsCount?: number;
}[];
const checks = load("link-checks.json") as { id: string; title?: boolean; day?: boolean }[];
const notes: Parameters<typeof project>[4] = readdirSync(dir)
  .filter((x) => /^(?:audit-|open-)?(?:critic|propose)-[a-f0-9]{64}\.json$/.test(x))
  .map((x) => JSON.parse(readFileSync(new URL(x, dir), "utf8")));
const answers = notes.flatMap((n) => n.rows);
const db = new DatabaseSync(input(`projection-${process.pid}.sqlite`));
project(db, id, research, tape, notes);
const inventory = db.prepare("SELECT count(distinct entity) n FROM candidate").get()?.n;
const status = db.prepare("SELECT count(*) n FROM candidate WHERE eligible<>0").get()?.n;
if (status || db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok")
  throw Error("G1 observation integrity");
db.close();
renameSync(input(`projection-${process.pid}.sqlite`), input("research.sqlite"));
const counters = sample.map((a) => {
  const r = research.routes.find((r) => r.cycle === a.cycle);
  if (!r) throw Error("invalid audit");
  const hit = checks.find((x) => x.id === a.id);
  const critic = answers.find(
    (x) =>
      x.id === a.id &&
      x.key === r.rule.key &&
      x.answer.weak &&
      "fields" in x &&
      Array.isArray(x.fields) &&
      x.fields.includes("검증할 전제"),
  );
  return { r, ok: !!hit?.day && !!hit.title, critic: critic?.answer, review: reviewNotes[r.cycle] };
});
const open = answers
  .filter((x) => x.key === "open" && x.answer.bottleneck)
  .flatMap((x) => {
    const e = research.intake.find((y) => y.event.id === x.id);
    const critic = answers.find((y) => y.id === x.id && y.key === "open" && y.answer.weak);
    return e && critic ? [{ event: e.event, idea: x.answer, critic: critic.answer }] : [];
  });
const count = (a: string[]) =>
  [...new Set(a)].map((k) => `${k} ${a.filter((y) => y === k).length}`).join(" · ");
const p = (n: number | null) => (n == null ? "—" : `${(100 * n).toFixed(1)}%`);
const f = (n: number | null | undefined) => (n == null ? "—" : n.toFixed(2));
const clean = (s: string) => s.replace(/[<>|[\]\\\n\r]/g, " ").slice(0, 240);
const link = (a: { url: string; title: string }) =>
  `[${clean(a.title)}](${encodeURI(a.url).replaceAll(")", "%29")})`;
const a = score.all;
const researchOnly = research.routes.flatMap((r) =>
  r.firms.map((company) => ({ cycle: r.cycle, ...verify(r, company.ticker, []) })),
);
if (researchOnly.some((x) => x.eligible)) throw Error("unverified issuer passed");
const matches = score.rows.filter((x) => x.hit === 1);
const totals = notes.reduce((m, r) => m + r.usage.inputTokens + r.usage.outputTokens, 0);
const opportunities = score.opportunities;
const md = [
  "# G1 선제 발굴 검증 기록",
  "**비공개 과거 재생 · 실험 " +
    id.slice(0, 12) +
    "**　" +
    policy.market.days[0] +
    " ~ " +
    policy.market.days.at(-1),
  "## 판단",
  "발표에서 조사 후보를 찾는 동작을 확인했다. 기업별 계약과 실적 귀속을 확정할 자료가 부족해 자동 편입은 모두 보류했다.",
  "판정 " +
    a.graded +
    "건 중 " +
    a.hits +
    "건 적중(" +
    p(a.rate) +
    "). 같은 날 비주도 분야의 평균은 " +
    p(a.random) +
    "다. 5일 안에 처음 진입해도 다음 날 이탈한 " +
    a.temporary +
    "건은 적중에 넣지 않았다.",
  "## 범위와 비교",
  "공식 발표의 최초 공개일과 확인 가능한 수정일 중 늦은 날 다음 정규장 종가를 관찰 기준으로 삼았다. SPY 거래일을 사용했다. 수집 시각은 별개다. 후보를 고정한 뒤 다음 5거래일의 최초 진입과 그 다음 거래일 지속 여부를 판정했다. 실제 당시 발송 기록은 없다.",
  "현재 구성 테마 중 SIXG의 시세가 없어 제외하고 " +
    policy.peers.length +
    "개 ETF를 고정했다. SPY 초과수익이 양수이고 20일 수익률이 상위 6개면 주도다. ETF를 분야의 대용으로 썼다. 이력상 수정된 일봉과 당시 구성의 차이, 출처 편중, 동일 발표의 복수 경로는 해석을 제한한다.",
  "무작위 열은 비주도 전체에서 같은 수를 뽑을 때의 정확한 기대값이다. 모멘텀은 같은 날 아직 주도권에 들어오지 않은 분야 중 상대수익 상위부터 같은 수를 뽑았다. 이 기준은 진입 문턱과 가까워 단기 순위 판정에 유리하다. 유사순위 열은 결과 확인 후 추가한 진단으로 순위 ±2 이내의 다른 비주도 분야다.",
  "|집합|판정|적중|적중률|무작위|모멘텀|유사순위|",
  "|---|---:|---:|---:|---:|---:|---:|",
  ...[
    ["전체", a],
    ["9월 이전", score.before],
    ["2026년 9월 이후", score.later],
    ["가격 순위 하위 절반", score.lagging],
  ].map((pair) => {
    const x = pair[1] as typeof a;
    return (
      "|" +
      pair[0] +
      "|" +
      x.graded +
      "|" +
      x.hits +
      "|" +
      p(x.rate) +
      "|" +
      p(x.random) +
      "|" +
      p(x.momentum) +
      "|" +
      p(x.near) +
      "|"
    );
  }),
  "",
  "관찰 시작 이후 패널 내 2일 지속 신규 주도 진입 " +
    opportunities.length +
    "회 중 " +
    opportunities.filter((x) => x.found).length +
    "회를 잡았다. 전체 미국 시장 포착률로 해석할 수 없다.",
  "## 관찰일 종가 기준 SPY 대비 변화",
  "단위는 %p다. 각 후보를 동일 가중했다. 비용·현금·체결을 반영한 계좌 수익률과 구별한다. 미성숙 건은 분모에서 뺐다.",
  "|거래일|표본|평균|중앙값|양수 비율|무작위 평균|모멘텀 평균|",
  "|---|---:|---:|---:|---:|---:|---:|",
  ...a.returns.map((w) =>
    [w.sessions, w.n, f(w.excess), f(w.median), p(w.positive), f(w.random), f(w.momentum)].join(" | "),
  ),
  "",
  "## 분야별 결과",
  "건수가 작고 같은 발표에서 여러 가설이 나올 수 있다. 분야별 적중 건수로 순위를 정하지 않는다.",
  ...Object.entries(score.byTheme).map(([k, x]) => `- ${names[k]} (${k})　${x.hits} / ${x.n}건`),
  "## 기업과 산업의 연결",
  "종목 후보 " +
    inventory +
    "개, 경로별 조사 " +
    researchOnly.length +
    "건, 편입 적격 0건. 당시 이익 추정치와 독립 언급 이력이 없어 반영도는 미확인이다. 아래 평가 대상은 초기 관찰 아이디어다. 회사명은 조사 목록이며 실제 공급자로 확인된 목록이 아니다.",
  "출처 " +
    count(research.intake.map((x) => x.event.source)) +
    " · 다음 장 대기 " +
    research.pending.length +
    "건. 수집 공백 " +
    JSON.stringify(gaps) +
    ". SEC와 외부 뉴스는 이 실험에 포함하지 않았다.",
  "경로 " +
    count(research.routes.map((x) => x.status)) +
    "\n\n분류 " +
    count(research.intake.map((x) => x.kind)) +
    "\n\nAI 보조 검토 " +
    notes.length +
    "회, 보고된 입출력 " +
    totals +
    "토큰. 모델에 결과나 원문을 제공하지 않았다. 정량 후보는 사전 규칙에서 나왔고 AI의 제안·반론은 별도 연구용이다.",
  "## 공시와 외부 뉴스 별도 대조",
  "결과를 확인한 뒤 고른 광통신 사례다. Tauric의 해당 발행사 최근 8-K 목록에서 관찰 기한까지 접수된 건을 찾고, 최대 20건의 관련 뉴스에서 엔비디아가 제목에 등장한 수를 셌다. 공동 보도자료와 재인용은 독립적인 매출 증거로 세지 않는다. 아래 건은 주도 진입 성적에 합치지 않았다.",
  ...receipts.map(
    (x) =>
      `- ${x.day}　${x.symbol}　${x.filings?.map((f) => `[${f.form}](${f.url})`).join(" ") || "미확인"} · 뉴스 표본 ${x.newsCount ?? "미확인"}건`,
  ),
  ...receipts
    .filter((x) => x.id === "f6e47f30952e5fae6ff7f6ad" && x.filings?.length)
    .map(
      () =>
        "루멘텀의 엔비디아 관련 증권 발행과 협력은 원문에서 확인했다. 아래 자동 광섬유 정렬 장비 가설은 별도 조사 대상이다. 양산 라인의 설비 발주와 납품사 공시가 다음 확인 지점이다.",
    ),
  ...receipts
    .filter((x) => x.id === "af4c3f5ce85f9d60e39c4b2b" && x.filings?.length)
    .map(
      () =>
        "코닝의 엔비디아 관련 워런트와 장기 제휴는 원문에서 확인했다. 이를 변압기 발주로 연결한 광범위한 키워드 규칙은 산업 경로를 잘못 분류할 위험이 있다.",
    ),
  `## 분류 밖 가설 ${open.length}건`,
  "아래는 범주 태그로 생성한 추가 조사 질문이다. 새로운 경로에 가격 성과를 소급 귀속하지 않았다.",
  ...open.map(
    (x) =>
      "### " +
      x.event.day +
      "　" +
      link(x.event) +
      "\n\n" +
      clean(x.idea.bottleneck ?? "") +
      "\n\n확인할 증거　" +
      clean(x.idea.check ?? "") +
      "\n\n반론　" +
      clean(x.critic.weak ?? ""),
  ),
  "## 고정 표본 근거 검토",
  "원문과 제목·일자 대조 " +
    counters.filter((x) => x.ok).length +
    " / " +
    sample.length +
    "건, 독립 호출 반론 " +
    counters.filter((x) => x.critic).length +
    "건, 추가 정성 검토 " +
    counters.filter((x) => x.review).length +
    "건. 독립 호출은 같은 모델의 별도 문맥이다. 링크 일치로 인과관계가 검증되지는 않는다.",
  ...counters.map(
    ({ r, ok, critic, review }) =>
      "- " +
      link(r.event) +
      "　" +
      r.rule.target +
      "　" +
      (ok ? "대조 완료" : "미확인") +
      "\n  - " +
      (review ?? "별도 검토 필요") +
      "\n  - 반론　" +
      clean(critic?.weak ?? "미확인") +
      "\n  - 추가 검증　" +
      clean(critic?.disprove ?? "미확인"),
  ),
  "## 관찰 기록 전체",
  `적중 ${matches.length}건과 모든 미적중·미판정 사례를 기준일 순서대로 표시한다.`,
  ...score.rows.map((x) => {
    const r = research.routes.find((y) => y.cycle === x.cycle);
    if (!r) throw Error("missing row");
    return (
      "### " +
      x.day +
      "　" +
      names[x.target] +
      " (" +
      x.target +
      ") · " +
      { confirmed: "적중", temporary: "일시 진입", miss: "미진입", pending: "대기" }[String(x.status)] +
      "\n\n" +
      link(r.event) +
      "\n\n" +
      [r.rule.event, r.rule.demand, r.rule.via].join(" → ") +
      "　" +
      classifyScope(r.event) +
      "\n\n조사 목록　" +
      r.firms.map((y) => y.ticker).join(" · ") +
      "\n\n반론　" +
      r.review.counter +
      "\n\n순환매 확인　" +
      r.review.confirm +
      "　성장 확인　" +
      r.review.growth +
      "\n\n시작 " +
      x.rank +
      "위 · 최초 진입 " +
      (x.entry ?? "—") +
      " · 확정 " +
      (x.confirmed ?? "—") +
      " · 21일 초과수익 " +
      f(x.returns[21]) +
      "%p"
    );
  }),
]
  .join("\n\n")
  .replaceAll(/\|\n\n(?=\|)/g, "|\n")
  .replaceAll(/\n\n(?=\d+ \| )/g, "\n");
writeFileSync(
  input("score.json"),
  JSON.stringify({ ...score, verified: researchOnly, open, audit: counters }, null, 2),
);
writeFileSync(input("report.md"), `${md}\n`);
writeFileSync(new URL("report.md", parent), `${md}\n`);
console.log(
  id.slice(0, 12),
  score.all.n,
  score.all.hits,
  inventory,
  counters.filter((x) => x.critic && x.ok).length,
  totals,
  hash(md).slice(0, 10),
);
