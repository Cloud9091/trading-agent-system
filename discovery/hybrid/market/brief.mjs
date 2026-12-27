import { ideaSummary } from "../report.mjs";
import { esc as e, link, serviceName } from "../report.mjs";
import { et, move } from "./prices.mjs";

export const pct = (x) => (Number.isFinite(x) ? `${(x > 0 ? "+" : "") + x.toFixed(2)}%` : "—");
const ink = (x) => (x > 0 ? "up" : x < 0 ? "down" : "");
const kst = (t) => new Date(Date.parse(t) + 9 * 3600000).toISOString().slice(0, 16).replace("T", " ");
const tag = { risk: "위험 검토", discovery: "산업 조사", monitor: "가설 점검" };
export const sectors = {
  energy: "에너지",
  information_technology: "정보기술",
  health_care: "헬스케어",
  utilities: "유틸리티",
  financials: "금융",
  materials: "소재",
  communication_services: "통신서비스",
  consumer_discretionary: "경기소비재",
  consumer_staples: "필수소비재",
  real_estate: "부동산",
  industrials: "산업재",
};
function overview(v) {
  const m = v.market.summary;
  if (!m?.sectors.length) return "";
  const top = m.sectors[0],
    low = m.sectors.at(-1),
    bench = m.indices[0];
  const divergent = bench && bench.change < 0 && m.positive > m.sectors.length / 2;
  return `<p>${e(m.date)}　${bench ? `${e(bench.name)} ${pct(bench.change)}　·　` : ""}업종 ${m.positive}/${m.sectors.length} 상승　·　${e(sectors[top.name] ?? top.key)} ${pct(top.change)}　/　${e(sectors[low.name] ?? low.key)} ${pct(low.change)}</p>
 ${divergent ? "<p>대표 지수는 내렸지만 과반의 업종은 올랐습니다. 약세가 다른 분야로 번지는지 다음 거래일에 확인합니다.</p>" : ""}`;
}
function moves(items) {
  return items
    ?.map((x) => `${x.symbol} ${pct(x.change)}${x.relative == null ? "" : ` (${pct(x.relative)}p)`}`)
    .join(" · ");
}
const row = (label, v) => (v ? `<dt>${e(label)}</dt><dd>${e(v)}</dd>` : "");
function proof(x) {
  const p = x.proof;
  return `<small>${link(x.url)} · ${p.status === "match" ? "본문 문구 일치" : p.status === "domain" ? "검색 단서 · 원문 미대조" : `자동 대조 미완료 ${e(p.reason ?? "문구 불일치")}`}</small>`;
}
export function pulse(v) {
  const m = v.market.summary;
  if (!m?.sectors.length) return "<p>동일 세션의 업종 자료가 부족합니다.</p>";
  const scale = Math.max(...m.sectors.map((s) => Math.abs(s.change)), 0.01);
  return `<header>TAURIC　/　${e(m.date)} 미국 거래일 ${m.stale ? "· 일부 지연" : ""}</header>
 <h2>업종 ETF ${m.sectors.length}개 중 ${m.positive}개 상승</h2>
 ${m.indices.map((x) => `<div class="idx">${e(x.name)} <b class="${ink(x.change)}">${pct(x.change)}</b></div>`).join("")}
 <hr>${m.sectors.map((x) => `<div class="bar ${ink(x.change)}"><span>${e(sectors[x.name] ?? x.key)}</span><div><i style="width:${(Math.abs(x.change) * 49) / scale}%;${x.change < 0 ? "right" : "left"}:50%"></i></div><b>${pct(x.change)}</b></div>`).join("")}
 <small>전일 대비 · 업종별 ETF 기준이며 개별 주식의 상승 비율과는 다릅니다.</small>`;
}
export function evidence(v) {
  const m = v.market.summary;
  if (!m) return "";
  const moves = Object.keys(v.market.series)
    .map((s) => move(v.market, s, v.benchmark, { date: m.date }))
    .filter((x) => x?.to === m.date);
  if (!moves.length) return "";
  return `<h3>검색에서 선택한 비교 대상</h3><small>${e(m.date)} 종가 등락률 · ${e(v.benchmark)} 대비 차이</small>
 ${moves.map((x) => `<div class="idx">${e(x.symbol)} <b class="${ink(x.change)}">${pct(x.change)}　${x.relative === null ? (x.symbol === v.benchmark ? "기준" : "비교 불가") : `${pct(x.relative)}p`}</b></div>`).join("")}
 <small>배당·분할 조정 일봉 ${moves.some((x) => !x.settled) ? "· 잠정치 포함" : ""} · 비교 대상의 수혜 여부는 미확인</small>`;
}
export function releases(v) {
  const m = v.macro;
  if (!m) return "<p>거시지표 수집 공백</p>";
  return `<h2>새로 확인된 경제지표</h2>
 <small>Tauric 지표 ${m.checked}개 중 직전 24시간에 수록된 값 · 전기 및 전년 동기 대비</small>
 ${m.rows.map((x) => `<div class="idx"><span>${e(x.name)}　${e(x.period)}</span><b>${pct(x.previous)}　/　${pct(x.year)}</b></div><small>관측값 ${e(x.value)} · ${e(x.unit)} · 수록 ${et(x.known)} ET</small>`).join("") || "새로 수록된 지표 없음"}`;
}
function headlines(v) {
  const h = v.headlines;
  if (!h) return "<p>헤드라인 수집 공백</p>";
  const topics = new Set(),
    selected = [];
  for (const x of h.entries) {
    if (!x.topic || topics.has(x.topic)) continue;
    topics.add(x.topic);
    selected.push(x);
  }
  return `<h2>다른 분야도 확인하기</h2><small>Tauric 중요도 상위 기사 ${h.entries.length}건에서 주제별 최신 제목만 추렸습니다. 원문 대조 전 단서입니다.</small>
 ${selected
   .slice(0, 7)
   .map((x) => `<p><small>${et(x.time)} ET · ${e(x.publisher)}</small>${link(x.url, x.title)}</p>`)
   .join("")}`;
}
export function calendar(v) {
  return `<h2>다음에 확인할 일정</h2><small>중요도 순 · 시각은 미국 동부와 한국 기준</small>
 ${
   v.calendar
     .map(
       (
         x,
         i,
       ) => `<div class="event"><header>0${i + 1}　${e(x.status)}${x.changed ? " · 변경" : ""}</header><h3>${e(x.title)}</h3>
 <strong>${x.time ? `${et(x.time)} ET　/　${kst(x.time)} KST` : e(x.day || "날짜 미정")}</strong>
 <p>${e(x.why)}</p><small>${e([x.was && `이전 ${x.was}`, x.window, x.checkDay && `재확인 ${x.checkDay}`, x.notice, x.previousRank && x.previousRank !== x.rank && `${x.previousRank}위 → ${x.rank}위`, x.reason !== x.why && x.reason].filter(Boolean).join(" · "))}</small><dl>${row("판단 조건", x.watch)}${row("사전 전망", x.consensus || "수치 미확인")}</dl>${proof(x)}</div>`,
     )
     .join("") || "<p>확인된 예정 일정 없음</p>"
 }
 <h3>기대와 실제 결과</h3>${v.reviews.length ? "<small>발표 전 거래일 대비 누적 등락률 · 괄호는 비교 ETF 대비 차이</small>" : ""}
 ${v.reviews.map((r) => `<p>${link(r.url, r.title)}</p><dl>${row("사전 기록", r.baseline || r.watch || "비교 기준 없음")}${row("발표 결과", r.original ? `${r.original} → 정정 ${r.actual}` : r.actual)}${row("첫 종가", moves(r.moves) || "시세 대기")}${row("다음 종가", moves(r.nextMoves) || "시세 대기")}</dl>`).join("") || `<p>${v.prior ? "저장된 일정과 연결된 새 결과가 없습니다." : "첫 관찰입니다. 발표 전에 저장한 전망이 없어 예상 대비 차이를 판정하지 않았습니다."}</p>`}`;
}
export function eventCard(x) {
  return `<div class="event"><header>${e(x.date)}　/　${tag[x.route]} ${!x.time ? " · 정확한 시각 미확인" : ""}</header><h3>${e(x.headline)}</h3><p>${e(x.fact)}</p>
 <dl>${row("해석", x.impact)}${row("일봉", x.moves.length ? x.moves.map((m) => `${m.to} ${m.symbol} ${pct(m.change)}`).join(" · ") : "대조할 종가 대기")}</dl>${proof(x)}</div>`;
}
export function render(v, live = false) {
  const o = v.opportunity,
    u = v.receipt.usage;
  const count = v.news.concat(v.calendar).filter((x) => x.proof.status === "match").length;
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'"><title>시장 브리핑 · ${v.cut.slice(0, 10)}</title>
 <style>
 *{box-sizing:border-box}body{margin:auto;max-width:1230px;padding:3vw;background:#f3f4f0;color:#162f36;font:16px/1.6 system-ui,sans-serif;word-break:keep-all;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}main{display:grid;grid-template-columns:1.17fr 1fr;align-items:start;gap:20px}article,section{background:white;border-radius:12px;padding:clamp(18px,2.7vw,34px);margin-bottom:20px}section{background:#103c3c;color:white}header{color:#177068;font-weight:750;letter-spacing:.05em;font-size:13px}section header{color:#bce9ce}h1,h2,h3{letter-spacing:-.035em;line-height:1.4;margin:10px 0}h1{font-size:clamp(22px,2.65vw,34px);max-width:1030px}h2{font-size:22px}h3{font-size:18px;margin-top:18px}p{margin:9px 0}dl{display:grid;grid-template-columns:5.3em 1fr;gap:9px}dt{color:#276963;font-weight:650}dd{margin:0}.idx,.bar{display:flex;justify-content:space-between;align-items:center;padding:5px 0;font-size:14px;gap:8px}.bar span{color:#213c40;width:6em}.bar b{text-align:right;min-width:4.4em}.bar div{background:linear-gradient(90deg,#eff2ef 49.5%,#aabdb6 49.5%,#aabdb6 50.5%,#eff2ef 50.5%);flex:1;height:10px;position:relative}i{position:absolute;background:currentColor;height:100%}.up{color:#06796a}.down{color:#ae462d}.event,hr{margin-top:18px;padding-top:15px;border:0;border-top:1px solid #d8e3dd}small,footer{display:block;font-size:13px;color:#52666b;margin-top:10px}a{color:#086759;text-underline-offset:3px}strong{font-size:14px;color:#7c5008}.idea{border-left:5px solid #d7a150}footer{padding:0 12px 32px}@media(max-width:800px){main{display:block}dl{grid-template-columns:4.6em 1fr}}@media print{article,.event{break-inside:avoid}body{font-size:12px}}
 </style></head><body>
 ${live ? '<p><a href="pulse.html">속보와 위험 · 변경된 일정 확인 →</a></p>' : ""}<section><header>MARKET WATCH　 /　 일일 브리핑　 ·　 ${et(v.cut)} ET　 /　 ${kst(v.cut)} KST</header>
 <h1>${e(v.thesis)}</h1>
 ${overview(v)}
 <p>${serviceName(v.receipt)}의 가설과 Tauric 시세 · 비공개 관찰 ${v.prior ? "갱신" : "시작"}</p></section>
 <main><div>
 <article><header>시장 전제 · 검색 기반 해석</header><dl>${row("기대", v.expectation)}${row("우려", v.concern)}${row("다른 설명", v.alternative)}${row("직전 판단", v.previous)}</dl>
 <small>뉴스와 아래 지표는 서로 다른 경로에서 수집했습니다. 발표 시각이나 원문을 확인하지 못한 항목은 조사 단서입니다.</small></article>
 ${ideaSummary(v.selection)}
 ${o?.lead ? `<article class="idea"><header>다음 수요를 찾는 가설</header><h2>${e(o.lead)}</h2><p>${e(o.chain)}</p><dl>${row("1~3개월", o.rotation)}${row("3~12개월", o.growth)}${row("반증", o.invalid)}</dl>${link(o.sourceUrl, "관련 보도")}<small>사업 가설 · 실제 수주, 주가 선반영, 매매 적격 미판정</small></article>` : ""}
 <article>${releases(v)}</article><article><h2>무엇이 바뀌었나</h2><small>보도와 해석을 구분했습니다. 일봉은 해당 구간의 움직임이며 발표 단독 효과를 뜻하지 않습니다.</small>${v.news.map(eventCard).join("")}</article>
 <article>${headlines(v)}</article></div>
 <div><article>${pulse(v)}${evidence(v)}</article><article>${calendar(v)}</article>
 <article><h2>검색에서 남은 공백</h2><small>아래는 웹 검색만으로 확인하지 못한 내용입니다. 종가와 새 경제지표는 별도로 수집한 Tauric 수치를 우선해 읽으세요.</small>
 ${v.gaps.map((x) => `<p>${e(x)}</p>`).join("")}</article></div></main>
 <footer>${serviceName(v.receipt)} 웹 도구 ${v.receipt.searches}회 · 원문 문구 자동 대조 성공 ${count}/${v.news.length + v.calendar.length}건 · 기준일 이후 등 제외 ${v.omitted}건
 <br>${u ? `입력 ${u.input_tokens}토큰 (캐시 ${u.cached_input_tokens ?? "미집계"}) · 출력 ${u.output_tokens}토큰` : "사용량 미확인"} · 기록 ${e(v.recorded)} · ${e(v.id.slice(0, 12))}</footer></body></html>`;
}
