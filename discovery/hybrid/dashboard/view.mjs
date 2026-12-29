import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { priorSessionQuote } from "../../../scripts/toss/calendar.mjs";
import { privateBrief } from "../experts/brief.mjs";
import { calendar, eventCard, evidence, pct, pulse, releases, sectors } from "../market/brief.mjs";
import { et } from "../market/prices.mjs";
import { story, subject } from "../market/pulse-brief.mjs";
import { panel, watchCases } from "../memory/brief.mjs";
import { operationDetails, operations, timeline } from "../ops/brief.mjs";
import { end } from "../ops/plan.mjs";
import { card, esc as e, link } from "../report.mjs";
import { haltedPages, hash, publish, read, root } from "../store.mjs";
import { publicSections } from "./public.mjs";

const asset = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const css = asset("style.css");
const script = asset("controls.js");
const digest = createHash("sha256").update(script).digest("base64");
const kst = (t) =>
  t ? new Date(Date.parse(t) + 32400000).toISOString().slice(5, 16).replace("T", " ") : "미수집";
const halts = {
  "public-content-check": "공개 전 내용 검사에서 막혔습니다.",
  git: "GitHub로 보내지 못했습니다.",
};
const icons = {
  reload: "M20 10a8 8 0 1 0-1 6m1-12v6h-6",
  logo: "M4 18v-5m5 5V8m5 10v-7m5 7V4",
  market: "M3 17l6-7 4 4 8-10m-6 0h6v6",
  expert: "M4 5h16v13H4zM8 9h8M8 13h6",
  idea: "M12 2l2.8 7.2L22 12l-7.2 2.8L12 22l-2.8-7.2L2 12l7.2-2.8Z",
  risk: "M12 3l10 17H2L12 3Zm0 6v4m0 3v.2",
  date: "M4 5h16v16H4zM4 10h16M8 3v4m8-4v4M8 14h2m4 0h2M8 17h2",
  watch: "M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  ops: "M2 12h5l3-9 4 18 3-9h5",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  down: "M6 9l6 6 6-6",
};
const icon = (name) => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[name]}"/></svg>`;
const go = (id, text) => `<a class="jump" href="#${id}">${text}${icon("arrow")}</a>`;
const row = (name, value) => (value ? `<dt>${e(name)}</dt><dd>${e(value)}</dd>` : "");
const fold = (id, title, note, body) =>
  `<details class="fold" id="${id}"><summary>${icon(id)}<strong>${title}</strong><span>${e(note)}</span>${icon("down")}</summary><div class="inside">${body}</div></details>`;
const group = (items, render) => items.map((x) => `<div class="item">${render(x)}</div>`).join("");
const sub = (title, body) =>
  body ? `<details class="sub"><summary>${e(title)}</summary>${body}</details>` : "";
export function savedResearch() {
  const file = new URL("CURRENT", root);
  if (!existsSync(file)) return null;
  try {
    const key = readFileSync(file, "utf8").trim();
    if (/^[a-f0-9]{64}$/.test(key)) {
      const run = read(`runs/${key}.json`);
      if (run && hash(run) === key) return run;
    }
  } catch {}
  return null;
}
function breadth(m) {
  if (!m?.sectors?.length) return "";
  const a = m.sectors,
    scale = Math.max(...a.map((x) => Math.abs(x.change)), 0.01);
  const name = (x) => e(sectors[x.name] ?? x.name);
  const strongest = a[0],
    weakest = a.at(-1);
  return `<div class="breadth"><div>업종 ETF <b>${m.positive} / ${a.length} 상승</b></div>
 <div class="blocks" aria-hidden="true">${a.map((x) => `<i title="${name(x)} ${pct(x.change)}" style="--height:${Math.round((39 * Math.abs(x.change)) / scale)}px" class="${x.change < 0 ? "neg" : "pos"}"></i>`).join("")}</div>
 <div class="range"><span>${name(strongest)} ${pct(strongest.change)}</span><span>${name(weakest)} ${pct(weakest.change)}</span></div></div>`;
}
function tape(m) {
  if (!m?.indices?.length) return "";
  const names = {
    sp500: "S&P 500",
    djia: "다우",
    nasdaq_composite: "나스닥",
    russell_2000: "러셀 2000",
    vix: "VIX",
  };
  return `<div class="tape">${m.indices.map((x) => `<span>${e(names[x.key.split(".").at(-1)] ?? x.name)} <b class="${x.change < 0 ? "down" : "up"}">${pct(x.change)}</b></span>`).join("")}</div>`;
}
function marketBody(m, quote) {
  return `${
    m
      ? `<dl>${row("기대", m.expectation)}${row("우려", m.concern)}${row("다른 설명", m.alternative)}${row("직전 판단", m.previous)}</dl>
 <h3>판단의 근거</h3>${m.news.map(eventCard).join("") || "새 발표 미확인"}`
      : "일일 시장 조사 대기"
  }
 ${pulse({ market: { summary: quote } })}
 ${m ? sub("일일 조사 시점의 비교 종목과 경제지표", evidence(m) + releases(m)) + sub("조사 공백", m.gaps.map((x) => `<p>${e(x)}</p>`).join("")) : ""}`;
}
function ideas(o, leads, run) {
  return `${o ? `<h3>${e(o.lead)}</h3><dl>${row("수혜 경로", o.chain)}${row("1~3개월", o.rotation)}${row("3~12개월", o.growth)}${row("기각 조건", o.invalid)}</dl>${link(o.sourceUrl, "관련 원문")}` : ""}
 <h3>추가 조사 후보 ${leads.length}건</h3><small>기사 제목으로 선별한 단서입니다. 계약과 수익 기여는 확인 전입니다.</small>
 ${sub(
   "분야별 후보와 보도 확인",
   group(leads, (x) => `${story(x)}<p>${e(x.question)}</p>`),
 )}
 <h3>저장된 산업 심층 조사</h3><small>최근 조사 ${kst(run?.created)} KST · 상단 가설과 별도로 조사한 사건입니다.</small>
 ${run?.cases.map((c, i) => sub(c.critic?.answer?.verdict || c.event.event, card(c, i))).join("") || "<p>저장된 조사 결과를 불러오지 못했습니다.</p>"}`;
}
function riskBody(p, urgent, other) {
  if (!p) return "속보 수집 대기";
  return `<p>헤드라인 또는 가격으로 감지한 잠정 신호입니다. 사건 원인과 시장 전반의 영향은 별도 확인이 필요합니다.</p>
 ${group(urgent, story) || "이번 자료의 긴급 분류 없음"}
 ${group(p.corrections, (x) => `${e(x.unconfirmed ? "정정 확인 대기" : x.closed ? "철회·해소 보고" : "내용 수정")} · ${story(x)}<small>이전 ${e(x.previous)}</small>`)}
 ${sub(`추가 관찰 신호 ${other.length}건`, group(other, story))}
 ${sub("최근 관측한 기사와 가격 변화", group(p.recent, story))}
 <small>24시간 이전 미해결 신호 ${p.olderRisks ?? 0}건 · 전 거래일 대비 지수 2%, 업종 4% 이상 변동을 점검합니다.</small>`;
}
function dates(m, p) {
  const rows = m && (!p || m.cut > p.cut) ? m.calendar : (p?.calendar ?? m?.calendar ?? []);
  return (
    calendar({ calendar: rows, reviews: m?.reviews ?? [], prior: m?.prior }) +
    `<h3>기업 실적 예정일</h3>${group(p?.companies ?? [], (x) => e([x.symbol, x.was && `${x.was} →`, x.day, x.due ? "결과 확인 대기" : "잠정", x.eps != null && `예상 EPS ${x.eps} ${x.currency ?? ""}`].filter(Boolean).join("　"))) || "미확인"}`
  );
}
function watch(p, cases) {
  return (
    group(
      p?.linked ?? [],
      (x) =>
        story(x) +
        group(
          x.links,
          (l) =>
            `<strong>${e(l.symbol)} · ${e(l.reason)}</strong><dl>${row("단기", l.rotation)}${row("장기", l.growth)}${row("반증", l.invalid)}</dl>`,
        ),
    ) +
      cases
        .map((c) => sub(`${c.p.symbol}　${c.p.product} · ${c.versions.length}차 기록`, panel(c, true)))
        .join("") || "추적 중인 가설 없음"
  );
}
// Translate detected headline terms only. The unmodified headline remains in the evidence.
function riskOverview(focus, m, other) {
  if (!focus) return ["관찰 중인 위험", m?.concern || other[0]?.title || "판단할 자료가 부족합니다."];
  if (focus.source === "price")
    return [
      `${focus.title} ${pct(focus.value)}`,
      "전일 대비 급변했습니다. 원인과 다른 업종으로 확산되는지 확인하세요.",
    ];
  const terms = [
    [/chip (?:limits|curbs|restrictions)/i, "반도체 규제"],
    [/oil (?:surges?|soars?|spikes?)/i, "유가 급등"],
    [/rate hike/i, "금리 인상"],
    [/credit downgrade/i, "신용등급 하락"],
    [/export (?:ban|controls?|restrictions?)/i, "수출 제한"],
    [/supply shortage/i, "공급 부족"],
  ]
    .filter(([pattern]) => pattern.test(focus.title))
    .map(([, term]) => term);
  return terms.length && !/\b(?:no|not|never|denies|unlikely|avoids?|rules? out)\b/i.test(focus.title)
    ? [
        `${terms.join(" · ")} 관련 보도`,
        `${subject(focus)}에 미칠 영향은 확인 전입니다. ${kst(focus.observed)} KST 감지`,
      ]
    : [subject(focus), focus.title];
}
export function dashboard(
  db,
  now,
  { run = savedResearch(), model = operations(db, now), publicPage = false, expertConfig, halted } = {},
) {
  const { m, p, b, active, rows } = model;
  const cases = watchCases(db);
  const current = (x) => active.get(x.id);
  const signals = Array.from(active.values())
    .filter(
      (x) =>
        x.risk &&
        !x.closed &&
        Date.parse(now) - Date.parse(x.available) <= 86400000 &&
        Date.parse(x.available) <= Date.parse(now),
    )
    .sort((a, b) => Date.parse(b.available) - Date.parse(a.available));
  const urgent = signals.filter((x) => x.risk === 2),
    other = signals.filter((x) => x.risk === 1);
  const leads = (p?.leads ?? []).filter(
    (x) => current(x)?.incident && Date.parse(now) - Date.parse(x.available) <= 86400000,
  );
  const expert = publicPage ? null : privateBrief(db, now, expertConfig);
  const fresh =
    expert?.issued &&
    expert.issued >= (m?.recorded ?? "") &&
    Date.parse(now) - Date.parse(expert.issued) < 86400000
      ? expert
      : null;
  const lead = fresh?.answer.paths.find((x) => !["기각", "약화"].includes(x.change));
  const o = m?.opportunity;
  const quote = p ? p.market : m?.market.summary;
  const stale =
    quote &&
    !priorSessionQuote(p?.sessions?.US, quote, now) &&
    (quote.stale || quote.date !== et(now).slice(0, 10));
  const [alert, risk] = riskOverview(urgent[0], m, other);
  const pub = publicPage
    ? publicSections({ m, p, quote, leads, urgent, other, run, cases, next: model.next })
    : null;
  const warnings = publicPage ? (p?.gaps.length ? ["일부 자료 미확인"] : []) : [...(p?.gaps ?? [])];
  if (expert?.urgent) warnings.push(`계정 위험 단서 ${expert.urgent}건 · 검증 전`);
  if (!publicPage && p?.sessions?.US?.error) warnings.push("미국 거래일 확인 실패 · " + p.sessions.US.error);
  if (!p) warnings.push("속보 수집 대기");
  if (!m) warnings.push("일일 조사 대기");
  if (m && Date.parse(now) - Date.parse(m.cut) > 86400000) warnings.push("일일 판단 24시간 경과");
  if (!publicPage && rows[0] && ["실패", "중단", "누락"].includes(rows[0].state))
    warnings.push(`최근 작업 ${rows[0].state}`);
  if (stale) warnings.push("시세 시점 확인 필요");
  const header = `<header class="mast"><div><span class="logo">${icon("logo")}</span><h1>투자 브리핑</h1><span class="market">미국 시장</span></div><div class="updated"><span>${now > end ? "시험 종료" : publicPage ? "공개 브리핑" : "비공개 시험"}</span> ${kst(now)} KST 저장<button id="refresh" type="button" title="최신 저장본 새로고침" aria-label="최신 저장본 새로고침">${icon("reload")}</button></div></header>`;
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">${publicPage ? `<meta name="briefing-published" content="${e(now)}">` : ""}<meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${digest}'; base-uri 'none'"><title>투자 브리핑 · 미국 시장</title><style>${css}</style></head><body>
 ${header}
 <main class="board">${
   halted && !publicPage
     ? `
 <p class="halted" role="status"><b>공개 페이지가 ${kst(halted.since)} KST부터 멈춤</b> ${e(halts[halted.stage] ?? "원인 확인 필요")}</p>`
     : ""
 }
 <section class="hero"><div class="heroGrid"><div><div class="eyebrow">${fresh ? "AI 종합 판단" : "AI 핵심 판단"} <time>${kst(fresh?.issued ?? m?.cut)} KST</time></div>
 <h2>${e(fresh?.answer.thesis || m?.thesis || "일일 시장 분석을 기다리고 있습니다.")}</h2>${go(fresh ? "expert" : "market", "판단 근거")}</div>${breadth(quote)}</div>
 ${tape(quote)}${quote ? `<small>시세 ${e(quote.date)} 거래일 · 전일 대비 · ${kst(quote.seen ?? p?.cut)} KST 수집${stale ? " · 시차 주의" : ""}</small>` : ""}</section>
 <div class="highlights">
 <section class="callout"><div class="eyebrow">${icon("idea")} 투자 기회 <time>${o?.lead ? "AI 가설" : "탐색 후보"}</time></div>
 <h2>${e(lead?.sector || o?.lead || (leads[0] && subject(leads[0])) || "신규 후보 대기")}</h2>
 <p>${e(lead?.chain || o?.chain || leads[0]?.question || "확인된 신규 기회가 없습니다.")}</p>
 ${go(lead ? "expert" : "idea", "수혜 조건과 산업 조사")}</section>
 <section class="callout caution"><div class="eyebrow">${icon("risk")} 위험 신호 <time>${!p || p.gaps.some((x) => x.includes("기사 수집 실패")) ? "수집 공백" : `긴급 검토 ${urgent.length}건`}</time></div>
 <h2>${e(alert)}</h2><p>${e(risk)}</p>${fresh ? `<p>${e(fresh.answer.risk)}</p>` : ""}${go("risk", "위험 근거와 후속 보도")}</section>
 </div>
 <div class="notice"><span>피드 ${kst(p?.cut)} KST</span><span class="warning">${e([...warnings, !publicPage && b.hold].filter(Boolean).join(" · ") || "최근 수집 완료")}</span>${go("ops", "운영 기록")}</div>
 <div class="heading"><h2>상세 분석</h2><button hidden type="button" id="collapse">모두 접기</button></div>
 <div class="list">
 ${expert ? fold("expert", "전문가 글과 독립 분석", expert.title, expert.html) : ""}
 ${fold("market", "시장 판단과 근거", `주요 뉴스 ${m?.news.length ?? 0}건 · 업종 ETF ${quote?.sectors.length ?? 0}개`, pub?.market ?? marketBody(m, quote))}
 ${fold("idea", "투자 기회와 산업 조사", `탐색 후보 ${leads.length}건 · 심층 조사 ${run?.cases.length ?? 0}건`, pub?.idea ?? ideas(o, leads, run))}
 ${fold("risk", "위험 신호와 속보", `긴급 검토 ${urgent.length}건 · 관찰 ${other.length}건`, pub?.risk ?? riskBody(p, urgent, other))}
 ${fold(
   "watch",
   "기업별 가설 추적",
   cases
     .map((c) => c.p.symbol)
     .slice(0, 6)
     .join(" · ") || "등록 대기",
   pub?.watch ?? watch(p ? { ...p, linked: p.linked.filter((x) => current(x)?.links.length) } : null, cases),
 )}
 ${fold("date", "주요 일정과 실적 발표", `시장 일정 ${m?.calendar.length ?? 0}건 · 기업 ${p?.companies?.length ?? 0}곳`, pub?.date ?? dates(m, p))}
 ${fold("ops", "시스템 운영 일지", now > end ? "시험 종료" : `다음 피드 ${model.next("pulse")}`, pub?.ops ?? operationDetails(model) + timeline(model))}
 </div>
 <footer>${publicPage ? "공개 시장 자료에 기반한 조사 가설입니다." : "저장 시점의 비공개 관측입니다."} 새로고침하면 마지막 저장본을 볼 수 있습니다.</footer>
 </main><script>${script}</script></body></html>`;
}

// Scheduled workers publish once, after the parent has recorded the outcome.
export function refreshDashboard(db, now = new Date().toISOString(), model) {
  if (!model && process.env.TRADING_PILOT_CHILD) return;
  publish("dashboard.html", dashboard(db, now, { model, halted: haltedPages() }));
}
