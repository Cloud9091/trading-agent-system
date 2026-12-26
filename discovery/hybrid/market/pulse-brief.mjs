import { esc as e, link } from "../report.mjs";
import { et } from "./prices.mjs";

import { topicsFor } from "./signals.mjs";

const time = (t) => (t ? `${et(t)} ET` : "시각 미확인");
const labels = {
  product_launch: "제품 출시",
  regulation: "규제",
  merger: "인수합병",
  acquisition: "인수",
  partnership: "제휴",
  macro: "거시경제",
  earnings: "실적",
  technology: "기술",
};
export function subject(x) {
  return topicsFor(x.title).join(" · ") || labels[x.topic] || x.topic;
}
export function story(x) {
  const lag = Math.round((Date.parse(x.available) - Date.parse(x.time)) / 60000);
  const stamp = { listed: "목록 등재 ", published: "게재 ", available: "제공 " }[x.timeKind] ?? "";
  const delay =
    x.source === "feed" && x.timeKind === "published" && lag > 0 ? ` · 게재 대비 ${lag}분 지연` : "";
  return `<b>${e(subject(x))}</b>　${x.source === "price" ? e(`${x.title} ${x.value}%`) : x.url ? link(x.url, x.title) : e(x.title)}
 <small>${e(x.publisher ?? "일일 탐색")} · ${stamp}${x.time ? time(x.time) : e(x.date)} · 수록 ${time(x.available)}${delay}${x.observed && x.risk === 2 ? ` · 첫 감지 ${time(x.observed)}` : ""}</small>`;
}
const list = (xs, f, empty) => xs.map((x) => `<div>${f(x)}</div>`).join("") || `<p>${empty}</p>`;
export function renderPulse(v) {
  const urgent = v.risks.filter((x) => x.risk === 2),
    other = v.risks.filter((x) => x.risk === 1);
  const focus = urgent[0] ?? other[0];
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';base-uri 'none'"><title>시장 변화 추적</title>
 <style>*{box-sizing:border-box}body{max-width:1180px;padding:3%;margin:auto;background:#f3f4f0;color:#172e30;font:16px/1.55 system-ui,sans-serif;word-break:keep-all;overflow-wrap:anywhere}header,article,aside{border-radius:14px;padding:24px 28px;margin-bottom:18px;background:white}header{background:#103c3c;color:white}header a{color:#beead9}h1,h2{letter-spacing:-.04em;line-height:1.35;margin:8px 0 14px}h1{font-size:clamp(23px,3vw,32px)}h2{font-size:21px}main{display:grid;grid-template-columns:1.05fr 1fr;gap:18px}p{margin:8px 0}small{display:block;color:#536869;font-size:13px;margin:6px 0}header small{color:#c2ded7}div,details{margin-top:14px;border-top:1px solid #dce6e1;padding-top:14px}summary{cursor:pointer}a,b{color:#096459}aside{color:#854420;background:#fff3db;font-size:14px}.risk b{color:#963c2a}@media(max-width:760px){main{display:block}header,article,aside{padding:18px}}</style>
 <header><small>MARKET WATCH　/　P4.2　·　${time(v.cut)}　·　비공개 단일 관측</small>
 <h1>${urgent.length ? `긴급 검토 ${urgent.length}건 · ` : ""}${focus?.source === "price" ? "가격 급변 원인을 확인하세요" : focus ? `${e(subject(focus))} 관련 보도를 우선 확인하세요` : "이번 자료에서 분류한 위험 신호 없음"}</h1>
 <p>기사 ${v.feedCount}건 조회　·　새 기록 ${v.changes.length}건　·　산업 조사 후보 ${v.leads.length}개　·　추가 점검 요청 ${v.jobs}건</p>
 ${v.dailyCut ? `<small><a href="market.html">일일 판단 · ${time(v.dailyCut)}</a>　${e(v.thesis)}</small>` : ""}</header>
 ${v.gaps.length ? `<aside>${v.gaps.map(e).join("　/　")}</aside>` : ""}
 <main><section><article class="risk"><h2>먼저 확인할 위험</h2><small>제목 또는 가격으로 감지한 잠정 신호입니다. 원인과 파급 범위는 미확인이며, 반등만으로 해제하지 않습니다.</small>
 ${list(urgent, story, "긴급 분류 없음")}
 ${v.olderRisks ? `<small>24시간 이전의 미해결 신호 ${v.olderRisks}건은 별도 위험 기록에 유지합니다.</small>` : ""}
 <details><summary>관찰 중인 위험 단서 ${other.length}건</summary>${list(other, story, "없음")}</details>
 ${v.corrections.length ? `<h2>정정과 후속 확인</h2>${list(v.corrections, (x) => `${e(x.unconfirmed ? "정정 확인 대기" : x.closed ? "철회·해소 보고" : "내용 수정")} · ${story(x)}<small>이전 ${e(x.previous)}</small>`, "")}` : ""}</article>
 <article><h2>기존 가설에 미칠 영향</h2><small>심층 조사 대기열로 전달합니다. 기업의 수주와 이익 판단은 새 원문으로만 바뀝니다.</small>
 ${list(v.linked, (x) => `${story(x) + x.links.map((l) => `<p><b>${e(l.symbol)}</b> · ${e(l.reason)}</p>`).join("")}<small>1~3개월　${e(x.links[0].rotation)}<br>3~12개월　${e(x.links[0].growth)}<br>반증　${e(x.links[0].invalid)}</small>`, "연결된 가설 없음")}</article>
 <article><h2>다음 일정</h2><small>미국 동부 기준 · 일정이 지나도 결과를 확인할 때까지 유지합니다.</small>
 ${v.updates?.length ? list(v.updates, (x) => `${link(x.url, x.title)} · ${e(x.actual)}`, "") : ""}
 ${list(v.calendar, (x) => `<b>${x.rank} · ${e(x.status)}　${x.time ? time(x.time) : e(x.day || x.window || "미정")}</b><p>${link(x.url, x.title)}</p><small>${e([x.previousRank && x.previousRank !== x.rank && `${x.previousRank}위 → ${x.rank}위`, x.reason, x.was && `변경 전 ${x.was}`, x.notice, x.checkDay && `재확인 ${x.checkDay}`].filter(Boolean).join(" · "))}</small>`, "일정 미확인")}
 <h3>기업 실적　·　${v.checked}개사 조회</h3>${list(v.companies, (x) => e([x.symbol, x.was && `${x.was} →`, x.day, x.due ? "결과 확인 대기" : "잠정", x.eps != null && `EPS 예상 ${x.eps} ${x.currency ?? ""}`].filter(Boolean).join("　")), "제공된 날짜 없음")}</article></section>
 <section><article><h2>새로운 수요를 찾을 질문</h2><small>최근 하루 수록분 중 분야별 한 건입니다. 제목을 이용한 탐색 후보로 원문과 실적 연결은 미확인입니다.</small>
 ${list(v.leads, (x) => `${story(x)}<p>${e(x.question)}</p>`, "조사할 신규 단서 미확인")}</article>
 <article><details><summary>관측 내역 펼치기</summary>${list(v.recent, story, "관측 없음")}</details>
 <small>조회 시작 ${time(v.start)} · 주요 기사 최대 75건과 최신 25건 · 수록 지연 가능 · 마지막 피드 응답 ${v.lastGood ? time(v.lastGood) : "미확인"} · 시세 기준일 ${e(v.market?.date ?? "미확인")}</small></article></section></main></html>`;
}
