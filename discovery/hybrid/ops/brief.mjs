import { et } from "../market/prices.mjs";
import { activeSignals } from "../market/signals.mjs";
import { daily, latest } from "../market/track.mjs";
import { limits } from "../memory/journal.mjs";
import { esc as e, link } from "../report.mjs";
import { budget, cap, end, plan, sessions } from "./plan.mjs";

const kst = (t) =>
  t ? new Date(Date.parse(t) + 32400000).toISOString().slice(5, 16).replace("T", " ") : "대기";
export function operations(db, now) {
  const p = latest(db),
    m = daily(db),
    b = budget(db, now);
  const rows = db
    .all("SELECT * FROM operations ORDER BY due DESC")
    .map((x) => ({ ...x, d: JSON.parse(x.details ?? "{}") }));
  const future = plan(m?.calendar).filter((x) => x.due > now);
  const pending = db.all(
    "SELECT path,priority FROM jobs WHERE status IN ('budget','ready','running') AND kind='deep'",
  );
  const collected = rows.filter((x) => x.lane === "pulse" && x.d.cut);
  const last = collected.find((x) => x.state !== "수집 장애");
  const missed = rows.filter((x) => ["중단", "누락", "실패", "수집 장애"].includes(x.state)).length;
  const alerts = collected.flatMap((x) => x.d.signals ?? []);
  const signals = activeSignals(db);
  const active = new Map(signals.map((x) => [x.id, x]));
  const lowered = alerts.filter((x) => active.get(x.id)?.note).length;
  const gaps = collected.filter((x) => x.d.gaps?.length).length;
  const lags = alerts
    .map((x) => x.lag)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const day = sessions.filter((x) => x <= et(now).slice(0, 10)).length;
  const metrics = [
    ["실행 환경", "G1.5 개발 · 예약과 게시 꺼짐"],
    ["피드 응답", `${collected.filter((x) => x.state !== "수집 장애").length}회`],
    ["누락·장애", `${missed}회`],
    ["긴급 분류 누계", `${alerts.length}건`],
    ["기업 재조사 대기", `${pending.length}건`],
  ];
  const next = (lane) => {
    const t = future.find((x) => x.lane === lane);
    const held =
      lane === "research" &&
      t &&
      t.due.slice(0, 10) === now.slice(0, 10) &&
      (t.kind === "심층 조사" ? b.hold || b.deep : b.unknown || b.market);
    return t ? `${kst(t.due)}　${t.kind}${held ? " · 보류 예정" : ""}` : "시험 종료";
  };
  return { p, m, b, rows, active, day, metrics, next, lowered, lags, gaps, last };
}
export function operationDetails({ p, b, metrics, next, lowered, lags, gaps }) {
  return ` ${p?.gaps.length || b.hold ? `<aside>${[b.hold, ...(p?.gaps ?? [])].filter(Boolean).map(e).join("　/　")}</aside>` : ""}
 <nav>${metrics.map(([k, v]) => `<section>${k}<b>${v}</b></section>`).join("")}</nav>
 <small>일부 수집·자료 공백 ${gaps}회 · 긴급 분류 후 하향 ${lowered}건 · 신규 긴급 신호 수록부터 감지까지 중앙값 ${lags.length ? `${Math.round((lags[Math.floor((lags.length - 1) / 2)] + lags[Math.floor(lags.length / 2)]) / 2)}분` : "대기"}</small>
 <div class="statusgrid"><section><h2>다음 확인 · 한국 시각</h2><p>피드　${next("pulse")}</p><p>조사　${next("research")}</p>
 <small>잠자기·로그아웃 중에는 수집하지 않습니다. 화면을 다시 열어 저장 시각을 확인하세요.</small></section>
 <section><h2>오늘의 모델 사용량 · UTC</h2><b>${b.total.toLocaleString("en-US")} 토큰</b><small>시장 탐색 ${b.tokens.market.toLocaleString("en-US")} (하루 1회) · 조사 ${b.tokens.research.toLocaleString("en-US")} / ${limits.research.toLocaleString("en-US")} · 반론 ${b.tokens.counter.toLocaleString("en-US")} / ${limits.counter.toLocaleString("en-US")} (하루 1회) · 심층 합계 ${cap.toLocaleString("en-US")} · 호출 전 기준으로 한 번의 응답이 한도를 넘을 수 있습니다. Radar 별도 · 금액 미집계</small></section></div>
`;
}
export function timeline({ rows }) {
  return ` <article><h2>최근 실행 · 한국 시각</h2><table><tr><th>예정</th><th>작업</th><th>결과</th><th>기록</th></tr>
 ${rows
   .slice(0, 20)
   .map(
     (r) =>
       `<tr><td>${kst(r.due)}</td><td>${e(r.d.type ?? r.kind)}</td><td>${e(r.state)}</td><td>${e(r.d.error ?? r.d.reason ?? (r.d.cut ? `기사 ${r.d.feed}건 · 추가 ${r.d.added}건` : ""))}</td></tr>`,
   )
   .join("")}
 </table><p><small>시험 종료 ${kst(end)} KST · 이후 신규 API와 모델 호출 중지 · 일시적인 누락은 다음 실제 관측에서 기록합니다.</small></p></article>`;
}
export function renderOps(db, now, model = operations(db, now)) {
  const { p, m, active, day, last } = model;
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none'"><title>시장 관찰 운영 일지</title>
 <style>*{box-sizing:border-box}body{background:#f1f4f1;color:#163633;margin:0 auto;max-width:1050px;padding:3%;font:16px/1.6 system-ui,sans-serif;word-break:keep-all;overflow-wrap:anywhere}header,article,section{background:white;border-radius:14px;padding:22px;margin:15px 0}header{background:#103c3c;color:white}header a{color:#c8f8e1}a{color:#056859}h1,h2{line-height:1.35;letter-spacing:-.04em;margin:10px 0}h1{font-size:clamp(23px,3.5vw,32px)}h2{font-size:20px}.statusgrid,nav{display:grid;gap:14px;grid-template-columns:repeat(2,1fr)}nav{grid-template-columns:repeat(4,1fr)}nav section{margin:0}b{display:block;font-size:24px}p{margin:7px 0}small{opacity:.8}aside{padding:15px;background:#fff1d4;color:#79441b;border-radius:10px;margin-bottom:15px}table{border-collapse:collapse;width:100%;font-size:14px}th,td{text-align:left;border-bottom:1px solid #dbe3df;padding:9px 5px}tr td:first-child{min-width:7em}@media(max-width:650px){.statusgrid{display:block}nav{grid-template-columns:1fr 1fr}article{padding:13px}}</style>
 <header><small>PRIVATE　/　미국 시장　·　${e(et(now))} ET　·　${kst(now)} KST 저장</small>
 <h1>${now > end ? "시험 기간 종료" : `시장 관찰 ${day} / 10 거래일`}　·　${last ? `최근 피드 응답 ${kst(last.d.cut)}` : "첫 피드 응답 대기"}</h1>
 <a href="pulse.html">변화와 위험</a>　<a href="market.html">시장 브리핑</a>　<a href="watch.html">기존 가설</a>　<a href="report.html">산업 조사</a></header>
 ${operationDetails(model)}
 <article><h2>가장 먼저 확인할 내용</h2><small>일일 판단 저장 ${kst(m?.recorded)} KST</small><p>${e(m?.thesis ?? "일일 탐색 대기")}</p>
 ${
   p?.risks
     .filter((x) => x.risk === 2 && active.get(x.id)?.risk === 2)
     .slice(0, 3)
     .map(
       (x) =>
         `<p>${x.url ? link(x.url, x.title) : e(x.title)}<br><small>수록 ${kst(x.available)} · 최초 관측 ${kst(x.observed)} KST</small></p>`,
     )
     .join("") ?? ""
 }
 ${(p?.leads ?? [])
   .slice(0, 3)
   .map((x) => `<p>· ${e(x.question)}</p>`)
   .join("")}
 <small>위험은 잠정 신호입니다. 최초 시험 전 관측은 신규 집계에서 제외합니다. 외부 알림과 주문은 실행하지 않습니다.</small></article>
 ${timeline(model)}</html>`;
}
