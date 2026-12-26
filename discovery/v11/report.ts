import { renameSync, writeFileSync } from "node:fs";
import { put, root } from "./io.ts";
import { ledger } from "./ledger.ts";
import type { Card } from "./logic.ts";
import { readRun } from "./result.ts";
import { labels } from "./types.ts";

process.umask(0o077);
const run = readRun();
const { id, plan: p, results: r, follow, audit } = run;
const out = `runs/${id}/`;
const cards = p.research.cards,
  early = cards.filter((c) => c.state === "watch"),
  rest = cards.filter((c) => c.state !== "watch");
const e = (v: unknown) =>
  String(v ?? "미확인")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const dir = { up: "증가", down: "감소", flat: "보합", unknown: "미확인" };
const status: Record<string, string> = {
  watch: "초기 가설",
  hold: "보류",
  reject: "기각",
  challenged: "정정",
  repeat: "중복",
  cap: "한도 초과",
  "priced-in": "예상과 일치",
};
const fmt = (n: number | null) =>
  n === null ? "기준 없음" : n.toLocaleString("ko-KR", { maximumFractionDigits: 3 });
const basis = { previous: "이전", guidance: "가이던스", consensus: "시장 예상" };
function detail(c: Card) {
  const x = c.x,
    v = c.idea,
    h = follow.find((y) => y.id === c.id);
  const facts = c.changes.dimensions.flatMap((a) =>
    a.facts.map(
      (f) =>
        `<li>${e(f.metric)} · ${f.prior === null ? "" : `${basis[f.basis]} ${fmt(f.prior)} → `}${fmt(f.now)} ${e(f.unit)} · 예상 대비 ${dir[f.surprise]}</li>`,
    ),
  );
  const rows = c.changes.dimensions
    .map((a) => {
      const cond = c.conditions[a.axis];
      return `<tr><th>${labels[a.axis]}</th><td>${dir[a.outlook]}</td><td>${e(cond.if)} → <b>${dir[cond.then]}</b></td></tr>`;
    })
    .join("");
  const up = c.upstream.filter((t) => t.exposed).map((t) => t.issuer);
  const downstream = c.companies.filter((t) => t.exposed).map((t) => t.issuer);
  const probe = h?.checks.filter((y) => y.due).length;
  return `<details id="${e(c.id)}" ${x.id === "example-GLW" && h ? "open" : ""}>
 <summary><time>${e(c.day)}</time><b>${e(c.topic)}</b><small>${e(x.group)} · ${e(status[c.state])}</small></summary>
 <article><h3>${e(v.change)}</h3><p>${e(v.mechanism)}</p>
 <p><a href="${e(x.url)}" rel="noreferrer">원자료 ↗</a>　${e(x.issuer ?? x.feed)} · 공개 기준 ${e(x.day)} · 수집 ${e(x.observed.slice(0, 10))} · ${e(x.tags.join(" / "))}</p>
 <ul>${facts.join("")}</ul>
 <table><thead><tr><th>관점</th><th>기본 전망</th><th>조건이 맞을 때의 방향</th></tr></thead><tbody>${rows}</tbody></table>
 <p class="warn"><b>반론</b>　${e(c.critic.counter)}<br><b>확인할 증거</b>　${e(c.critic.test)}</p>
 <div class="pair"><section><b>1–3개월 · 순환매</b><p>${e(v.rotation)}</p></section><section><b>3–12개월 · 성장</b><p>${e(v.growth)}</p></section></div>
 <p>다른 가능성　${e(v.alternative)}<br>기각 조건　${e(v.invalid)}</p>
 <p>최초 사건에서 확인된 기업　${e(up.join(", ") || "미확인")}<br>파생 가설에서 확인된 기업　${e(downstream.join(", ") || "없음")} · 최초 확인일 ${e(h?.confirmed)}<br>가격 비교　${e(c.basket ?? "대상 없음")} ${c.basket ? `${c.proxyUse === "primary" ? "직접" : "참고용"} · 당시 ${c.rank ?? "미확인"}위` : ""}</p>
 ${h ? `<small>기한이 지난 점검 ${probe}건 · 독립 사업 근거 ${new Set(h.checks.flatMap((y) => y.values.flatMap((a) => a.refs.map((f) => f.origin)))).size}건 · ${h.checks.some((y) => y.revised) ? "정정 검토 필요" : "가격과 별개로 평가"}</small>` : ""}
 </article></details>`;
}
const ratio = (x: { hits: number; n: number }) => (x.n ? `${x.hits} / ${x.n}` : "미판정");
const pct = (x: number | null) => (x === null ? "—" : `${(100 * x).toFixed(1)}%`);
function score(name: string, arm: typeof r.primary) {
  const m = arm.month;
  return `<tr><th>${name}</th><td>${ratio(arm.week)}</td><td>${ratio(m)}</td><td>${pct(m.random)} / ${pct(m.matched)} / ${pct(m.momentum)}</td></tr>`;
}
const base = p.policy.baseline;
const unknown = cards.filter((c) => c.changes.dimensions.every((d) => d.outlook === "unknown")).length;
const incomplete = r.diagnostic.count - r.diagnostic.graded;
const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'"><title>발굴 연구실 · G1.1</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4f6f4;color:#142f35;font:16px/1.7 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",sans-serif;word-break:keep-all;overflow-wrap:anywhere}main{max-width:1000px;margin:auto;padding:38px 22px 100px}header{background:#10363a;color:#f0fff8;padding:clamp(20px,4vw,44px);border-radius:20px}header b{color:#8bdfbd;letter-spacing:.06em}header p{margin:0;color:#d4e6dd}h1{line-height:1.3;font-size:clamp(24px,4vw,36px)}h2{margin:38px 0 14px;font-size:21px}small,time,footer{color:#576e72;font-size:14px}time{font-variant-numeric:tabular-nums;margin-right:18px}summary small{float:right}details,.box{background:white;border:1px solid #dce4e1;border-radius:12px;margin:9px 0;padding:15px 20px}summary{cursor:pointer}summary:hover,a,section b{color:#006e59}article{border-top:1px solid #dce4e1;margin-top:15px;font-size:15px}article h3{margin-bottom:0}table{width:100%;border-collapse:collapse;font-size:14px}td,th{padding:10px;text-align:left;border-bottom:1px solid #e5ebe6}thead{background:#ecf3f1}th{min-width:76px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:14px}section,.warn{padding:14px;border-radius:10px;background:#eef6f3}section p{margin:5px 0}.warn{background:#fcf3e7;color:#754318}footer{margin-top:40px} @media(max-width:740px){summary small{display:block;float:none}time{display:block}.pair{grid-template-columns:1fr}td,th{padding:7px 4px;font-size:13px}main{padding:14px 10px}.box,details{padding:14px}summary{list-style:none}summary:before{content:"＋";float:right}details[open] summary:before{content:"−"}}
</style><main>
<header><b>G1.1　/　비공개 과거 재생　·　${e(p.policy.market.through)} 가격 기준</b>
<h1>사건 ${p.obs.length}건에서 후속 조사 후보 ${early.length}건을 찾았습니다</h1>
<p>${r.primary.graded ? `직접 가격 비교가 가능한 후보 ${r.primary.graded}건을 분리했습니다.` : "후보를 직접 대표하는 가격 자료가 없어 선제 발굴 성적은 미판정입니다."} 기업 연결이 확인된 가설은 발행 시점 기준 ${early.filter((c) => c.companies.some((a) => a.exposed)).length}건입니다. 모의 편입과 주문은 실행하지 않았습니다.</p></header>
<div class="box"><b>결과를 읽는 법</b><p>총 ${cards.length}건 중 ${unknown}건은 세 관점 모두 기본 전망을 정할 근거가 부족했습니다. 아래 화살표는 각각의 조건이 충족된 경우만 가정합니다. 조건들이 동시에 실현된다는 뜻은 아닙니다.</p><small>간접 ETF ${r.diagnostic.count}건 중 이미 주도 중이거나 평가에서 제외된 건은 ${incomplete}건입니다. 비교 대상이 없는 가설은 ${early.filter((c) => !c.basket).length}건입니다.</small></div>
<h2>먼저 확인할 가설</h2><p>날짜는 자료 공개 후 첫 거래일로 가정했습니다. 실제 그날 발행한 기록은 없습니다. 각 항목을 열면 근거와 반론을 볼 수 있습니다.</p>
${early.map(detail).join("")}
<h2>선제 발굴 평가</h2><div class="box"><table><thead><tr><th>비교 대상</th><th>5일</th><th>21일</th><th>21일 무작위 / 유사 순위 / 모멘텀</th></tr></thead><tbody>
${score("G1.1 직접", r.primary)}${score("간접 ETF 참고용", r.diagnostic)}${score("기존 규칙 · 제품 표본", r.legacySubset)}${score("기존 규칙 · 확장 표본", r.legacyExpanded)}</tbody></table>
<p>분자는 첫 주도 진입 후 다음 거래일까지 주도를 유지한 건수입니다. 분모는 당일 비주도 상태였고 평가가 끝난 경우입니다. 31개 ETF의 20거래일 상승률 상위 20%이면서 SPY를 웃돌아야 주도로 봅니다.</p>
<p>기존 G1 고정 실험에서 5일 적중은 ${base.hits}/${base.count}건이었습니다. G1.1과 확장 표본 규칙을 같은 날짜와 수량으로 비교할 수 있는 쌍은 ${r.paired.ai.graded}건입니다. 간접 ETF의 상승은 세부 분야나 사업 가설의 성공으로 계산하지 않습니다.</p>
<small>가격 관측 ${e(base.start)} 이후 신규 진입 ${r.missed.length}회 · 직접 포착 5일 ${r.missed.filter((x) => x.captured5).length}회 / 21일 ${r.missed.filter((x) => x.why === "captured").length}회</small></div>
<p>신규 주도 진입 중 앞선 21거래일에 대응 분야가 없었던 경우 ${r.missed.filter((x) => x.why === "no mapped route").length}회 · 보류 ${r.missed.filter((x) => x.why === "held").length}회 · 간접 비교만 가능 ${r.missed.filter((x) => x.why === "weak proxy").length}회</p>
<h2>보류 및 제외 ${rest.length}건</h2>${rest.map(detail).join("")}
<footer>분기 공시 ${audit.feeds.SEC} · 연준 산업생산 ${audit.feeds.G17} · 제품 및 채택 ${audit.feeds.product} · 기타 발표 ${audit.feeds.external} · 입력 오류 ${p.gaps.length} · 분석 제외 ${p.research.log.length}<br>분기 비교는 계절성을 조정하지 않았습니다. 생산량은 시장 지출의 간접 지표입니다. 발표에서 추출한 키워드와 AI의 조건부 추론은 실제 주문 증빙으로 쓸 수 없습니다. 같은 모델을 별도 문맥으로 실행했으며 사전 지식과 표본 선택 편향이 남습니다.<br>${e(p.policy.model)} · ${audit.records}개 응답 · ${fmt(audit.tokens)} 토큰 · ${audit.dates}개 날짜 재현 · ${id.slice(0, 14)}</footer></main></html>`;
put(`${out}result.json`, { id, audit, results: r, follow });
ledger(run);
for (const path of [`${out}report.html`, "report.html"]) {
  const target = new URL(path, root),
    temp = new URL(`${path}.${process.pid}`, root);
  writeFileSync(temp, html, { mode: 0o600 });
  renameSync(temp, target);
}
console.log({
  id,
  audit,
  early: early.length,
  other: rest.length,
  primary: r.primary.graded,
  diagnostic: r.diagnostic.month,
  missed: r.missed.length,
});
