import { readFileSync } from "node:fs";
import { experiments } from "./experiments.mjs";
import { counts, ids, korea, lanes, symbols, unique } from "./readers/g16.mjs";

const asset = (f) => readFileSync(new URL(f, import.meta.url), "utf8");

import { sensitive } from "../radar/pages.mjs";

const esc = (v) =>
  String(v ?? "")
    .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replaceAll("비공개 계약", "당사자 간 개별 계약")
    .replaceAll("초청형 비공개 거래", "초청 전용 거래")
    .replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const show = (xs) => (xs.length ? xs.map(esc).join(" · ") : "없음");
const pct = (n) => (Number.isFinite(n) ? (n > 0 ? "+" : "") + n + "%" : "—");
const table = (heads, rows) =>
  "<table><thead><tr>" +
  heads.map((h) => "<th>" + esc(h) + "</th>").join("") +
  "</tr></thead><tbody>" +
  rows.map((row) => "<tr>" + row.map((x) => "<td>" + esc(x) + "</td>").join("") + "</tr>").join("") +
  "</tbody></table>";
const fold = (name, content, cls = "") =>
  '<details class="' +
  cls +
  '"><summary>' +
  name +
  '</summary><div class="inner">' +
  content +
  "</div></details>";
const line = (title, body) =>
  body ? '<div class="line"><b>' + esc(title) + "</b><div>" + body + "</div></div>" : "";
const when = (t) => korea(t).slice(0, 16).replaceAll("-", ".");
const stamp = (d) => d.slice(5).replace("-", ".");
const horizon = (x) => (x === "rotation" ? "1~3개월" : "3~12개월");
export function safeUrl(raw) {
  try {
    const u = new URL(raw);
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.port ||
      u.hash ||
      u.search ||
      !u.hostname.includes(".") ||
      !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname) ||
      /(^|\.)(local|internal|test|example|invalid|localhost|x\.com|t\.co|t\.me|twitter\.com|threads\.(net|com)|kakao\.com|naver\.com|discord\.com|facebook\.com|instagram\.com|reddit\.com)$/i.test(
        u.hostname,
      )
    )
      return "";
    if (/[%@]|[A-Za-z0-9_-]{90}/.test(u.pathname)) return "";
    return sensitive(u.href) ? "" : u.href;
  } catch {
    return "";
  }
}
function cite(r) {
  const map = new Map(r.evidence.map((x) => [x.id, x]));
  return (text) =>
    esc(text).replace(/\[(e\d+(?:\s*,\s*e\d+)*)\]/g, (_, list) =>
      list
        .split(/\s*,\s*/)
        .map((id) => {
          const x = map.get(id);
          if (!x) return "<small>근거 미확인</small>";
          const url = safeUrl(x.url);
          const chip =
            '<small class="cite ' +
            (x.label === "원문 일치" ? "yes" : "") +
            '">' +
            esc(x.label) +
            (url ? " ↗" : "") +
            "</small>";
          return url
            ? '<a target="_blank" rel="noopener noreferrer" href="' +
                url.replaceAll("&", "&amp;").replaceAll('"', "&quot;") +
                '" aria-label="' +
                esc(new URL(url).hostname) +
                " " +
                esc(x.label) +
                '">' +
                chip +
                "</a>"
            : chip;
        })
        .join(" "),
    );
}
function thesis(r, x, t) {
  const fields = [
    ["새 근거", x.news],
    ["변화", x.change],
    ["경쟁 우위", x.whyCompany],
    ["지금인 이유", x.whyNow],
    ["가격 반영", x.whyNotYet],
    ["반론", x.counter],
    ["불리한 사실", x.risks?.join(" ")],
    ["재검토", x.reply],
    ["철회 조건", x.invalid],
    ["다음 확인", x.nextCheck],
  ];
  const src = unique(
    r.leads.filter((l) => l.symbol === x.symbol && l.lane !== "again").map((l) => ids[l.lane]),
  );
  return fold(
    '<span class="ticker">' +
      esc(x.symbol) +
      '</span><span class="story"><span class="meta">' +
      show(src) +
      "　/　" +
      horizon(x.horizon) +
      "</span>" +
      esc(x.title.replace(/\[e[\d, e]+\]/g, "")) +
      "</span>",
    fields.map(([label, v]) => line(label, t(v))).join("") +
      (x.rivals.length
        ? fold("경쟁사 비교", x.rivals.map((v) => line(v.symbol || v.company, t(v.why))).join(""))
        : ""),
    "idea",
  );
}
const origins = { explore: "새로 생긴 변화", story: "이어지는 흐름", market: "주가·전망의 움직임" };
function route(r, s) {
  const from = Object.keys(origins).filter((k) => r.leads.some((l) => l.symbol === s && l.lane === k));
  return (from.length ? from.map((k) => origins[k]).join(", ") + "에서 찾음. " : "") + r.paths[s].path;
}
function introductions(r) {
  const cards = [
    ...r.selected.map((x) => [x.symbol, "소개"]),
    ...r.watching.map((x) => [x.symbol, "관찰"]),
  ].filter(([s]) => r.intros?.[s]);
  const held = r.held.filter((x) => r.paths?.[x.symbol]);
  const later = held.length
    ? "<h4>조사했지만 보류한 기업</h4>" +
      held.map((x) => line(r.paths[x.symbol].name + " · " + x.symbol, esc(route(r, x.symbol)))).join("")
    : "";
  if (!cards.length) return later && '<div class="who">' + later + "</div>";
  return (
    '<div class="who"><h3>어떤 회사인가 <em>쉬운 소개</em></h3><div class="cards">' +
    cards
      .map(([s, status]) => {
        const x = r.intros[s];
        return (
          '<article><div class="meta">' +
          esc(s) +
          "　" +
          status +
          "</div><h4>" +
          esc(x.name) +
          "</h4><p><strong>" +
          esc(x.what) +
          "</strong></p><p>" +
          esc(x.why) +
          "</p>" +
          line("기회", esc(x.chance)) +
          line("위험", esc(x.risk)) +
          (r.paths?.[s] ? line("선정 과정", esc(route(r, s))) : "") +
          "</article>"
        );
      })
      .join("") +
    "</div>" +
    later +
    '<p class="muted">아래 조사 내용을 AI가 짧게 줄인 글입니다. 자세한 근거는 투자 가설에서 확인하세요.</p></div>'
  );
}
function comparison(r, t) {
  const ref = r.ref;
  return (
    fold(
      "G1.3 운영판과 비교",
      ref
        ? line("운영판 기준", when(ref.cutoff) + " KST") +
            line("시장 판단", esc(ref.thesis)) +
            line("기회", esc(ref.lead)) +
            line("수혜 경로", esc(ref.chain)) +
            line("G1.6", show(symbols(r.selected)) + " · " + t(r.shift)) +
            '<p class="muted">두 버전의 조사 시간과 범위가 달라 참고용으로만 비교합니다.</p>'
        : "이 회차 시작 전에 저장된 같은 미국 거래일의 G1.3 공개 시장 판단이 없습니다.",
    ) +
    (r.base
      ? fold(
          "C를 제외한 결과와 비교",
          line("A + B", show(r.base.symbols)) +
            line("시장 판단", t(r.base.view)) +
            line("관심 이동", t(r.base.shift)) +
            line("A + B + C", show(symbols(r.selected))) +
            line("시장 판단", t(r.view)) +
            '<p class="muted">A와 B의 조사 결과를 공유합니다. 작성 편차가 있어 선정 차이만으로 효과를 확정할 수 없습니다.</p>',
        )
      : "")
  );
}
function detailsForLane(r, k, t) {
  const list = r.leads.filter((x) => x.lane === k);
  const cards = symbols(list).map((s) => {
    const lead = list.find((x) => x.symbol === s);
    const status =
      k === "again"
        ? "비교용"
        : r.selected.some((x) => x.symbol === s)
          ? "소개"
          : r.watching.some((x) => x.symbol === s)
            ? "관찰"
            : r.studied.includes(s)
              ? "조사 후 보류"
              : "후보";
    const reasons = unique(list.filter((x) => x.symbol === s).map((x) => x.path));
    const clue = unique(
      list
        .filter((x) => x.symbol === s)
        .flatMap((x) => x.link.split(",").map((y) => ({ g: "집단", s: "개별", e: "전망 괴리" })[y.trim()[0]]))
        .filter(Boolean),
    );
    return (
      "<article><strong>" +
      esc(s) +
      "</strong>　" +
      status +
      (lead.origin ? "　" + show(clue) + " · " + esc(lead.origin) : "") +
      '<div class="muted">등록 전 21일 ' +
      pct(lead.prior.d21) +
      "　63일 " +
      pct(lead.prior.d63) +
      "</div>" +
      reasons.map((x) => "<p>" + t(x) + "</p>").join("") +
      line("보류 이유", t([...r.held, ...r.dropped].find((y) => y.symbol === s)?.why)) +
      "</article>"
    );
  });
  return fold(
    ids[k] + " · " + lanes[k] + "　" + cards.length + "곳",
    (k === "market"
      ? '<p class="muted">실제 계산 ' +
        esc(r.market.measured) +
        "곳 / 시세 확보 " +
        esc(r.market.priced) +
        "곳. 목록 밖에서 찾은 기업도 다른 산업까지 수혜가 번진 사례인지는 개별 근거로 판단합니다.</p>"
      : "") + (cards.join("") || "등록된 후보 없음"),
  );
}
function report(r, all) {
  const t = cite(r),
    history = all.filter((x) => x.official === r.official && x.round < r.round);
  const stats = counts(r, history),
    c = stats.find((x) => x.key === "market"),
    again = stats.find((x) => x.key === "again");
  const found = r.leads.filter((x) => x.lane !== "again");
  const result =
    [
      r.selected.length && "새로 소개하는 기업 " + r.selected.length + "곳",
      r.watching.length && "계속 지켜보는 기업 " + r.watching.length + "곳",
    ]
      .filter(Boolean)
      .join(" · ") || "이번에는 소개할 기업이 없습니다.";
  const head = ["후보 " + symbols(found).length + "곳", "심층 조사 " + r.studied.length + "곳"].join(" → ");
  const verified = r.evidence.filter((x) => x.label === "원문 일치").length;
  const reviewNotes = {
    "2026-12-28T12:01:51.294Z":
      "사후 점검에서 JBHT 경영진의 운임 전망 유보 발언과 OMDA의 추가 보험 적용 사례가 본문에서 빠진 점을 확인했습니다.",
    "2026-12-28T10:50:14.738Z":
      "동일 자료로 작성만 반복하자 C를 제외한 경우에도 5번 중 4번은 FORM과 DSP가 선정됐습니다. 최초 선정 차이에는 작성 편차가 섞였습니다.",
  };
  return (
    '<div class="round" data-round="' +
    r.id +
    '"><div class="intro"><div class="kicker">' +
    (r.official
      ? "미국 " + r.day + " · 정식 시험"
      : r.rehearsal
        ? "예약 예행 완료 · 정식 집계에서 제외"
        : "사전 점검 · 정식 집계에서 제외") +
    (r.partial ? " · 일부 조사 미완료" : "") +
    "</div><h2>" +
    result +
    "</h2><div>" +
    head +
    '</div><div class="meta">' +
    esc(r.priceDay || "미확인") +
    " 종가 기준　·　" +
    when(r.round) +
    " KST 분석 시작</div></div>" +
    introductions(r) +
    '<div class="split"><div><h3>투자 가설 <em>' +
    r.selected.length +
    "</em></h3>" +
    r.selected.map((x) => thesis(r, x, t)).join("") +
    (r.selected.length ? "" : "<p>" + t(r.empty || "선정 없음") + "</p>") +
    (r.watching.length
      ? "<h4>계속 보는 기업</h4>" + r.watching.map((x) => line(x.symbol, t(x.note))).join("")
      : "") +
    (r.awake.length
      ? fold(
          "기존 후보의 움직임",
          r.awake.map((x) => line(x.symbol, esc(x.since) + " 등록 · 최근 5일 " + pct(x.d5))).join(""),
        )
      : "") +
    "</div><div><h3>경로별 기여 <em>기업 수</em></h3>" +
    table(
      ["탐색 경로", "후보", "신규", "단독", "조사", "선정"],
      stats.map((x) => [
        ids[x.key] + " " + lanes[x.key],
        x.mine.length,
        x.newcomers.length,
        x.only.length,
        x.key === "again" ? "—" : x.studied.length,
        x.key === "again" ? "—" : x.selected.length,
      ]),
    ) +
    '<p class="muted">신규는 같은 시험에서 앞선 A·B·C 후보에 없던 기업, 단독은 이번 회차의 다른 본 경로에 없는 기업입니다.' +
    (again ? " A′는 후보까지만 비교합니다." : "") +
    "</p>" +
    (c && again
      ? '<div class="compare">C 단독　' + show(c.only) + "<br>A′ 단독　" + show(again.only) + "</div>"
      : "") +
    "</div></div>" +
    (reviewNotes[r.round] ? '<p class="note">' + reviewNotes[r.round] + "</p>" : "") +
    "<h3>판단 근거와 비교</h3>" +
    fold(
      "시장 변화와 다음 관심 분야",
      line("시장 판단", t(r.view)) +
        line("관심 이동", t(r.shift)) +
        line(
          "근거 대조",
          verified +
            "건 원문 일치 · " +
            r.evidence.filter((x) => x.label === "미대조").length +
            "건 미대조 · " +
            r.evidence.filter((x) => x.label === "추론").length +
            "건 추론",
        ) +
        '<p class="muted">원문 일치는 인용 문구가 출처에 나온다는 뜻입니다. 해석의 정확성을 보장하지 않습니다.</p>',
    ) +
    comparison(r, t) +
    fold("후보와 보류 이유 · 경로별 상세", r.active.map((k) => detailsForLane(r, k, t)).join("")) +
    (r.causes.length
      ? fold(
          "시장 역추적 · 단서와 확산 가능성",
          r.causes
            .map((x) =>
              line(
                { g: "집단", s: "개별", e: "전망 괴리" }[x.clues[0]?.[0]] || "기타",
                t(x.what) + " " + t(x.next),
              ),
            )
            .join(""),
        )
      : "") +
    (r.cost ? "<p>로컬 전용 · " + r.cost.toLocaleString("en-US") + " 토큰</p>" : "") +
    "</div>"
  );
}
function trial(x, data) {
  const { rounds, days, results = [] } = data;
  const formal = rounds.filter((r) => r.official);
  const completed = days.filter((x) => x.state === "완료").length;
  const diff = formal.filter((r) => r.base && !r.partial);
  const uniqueC = diff.flatMap((r) => counts(r).find((x) => x.key === "market")?.only ?? []);
  const history = days.map((d) => [
    d.day,
    d.state,
    rounds
      .find((x) => x.id === d.day)
      ?.selected.map((x) => x.symbol)
      .join(" · ") || "—",
  ]);
  const flagged = unique(days.map((x) => x.version).filter(Boolean)).length > 1 || days.some((x) => x.edited);
  const choices = [...rounds]
    .reverse()
    .map(
      (r) =>
        '<option value="' +
        r.id +
        '">' +
        (r.official ? r.day + " 미국" : when(r.round).slice(5) + (r.rehearsal ? " 예행" : " 점검")) +
        "</option>",
    )
    .join("");
  return (
    '<div class="row"><div><span class="badge">' +
    (days.every((d) => d.state === "예정")
      ? "정식 시험 대기"
      : days.some((d) => ["결과 대기", "예정"].includes(d.state))
        ? "시험 중"
        : "일정 종료") +
    "</span>　<strong>" +
    completed +
    " / " +
    days.length +
    '일 완료</strong>　<span class="meta">미국 ' +
    days[0].day +
    " ~ " +
    days.at(-1).day +
    '</span></div><label>회차 <select aria-label="표시할 회차">' +
    choices +
    "</select></label></div>" +
    '<div class="steps">' +
    days
      .map((d) =>
        ["완료", "부분 완료"].includes(d.state)
          ? '<a href="#' +
            x.id +
            "/" +
            d.day +
            '" aria-label="' +
            d.day +
            " " +
            d.state +
            '">' +
            stamp(d.day) +
            (d.state === "완료" ? " ✓" : " *") +
            "</a>"
          : '<span class="' +
            (d.state === "완료" ? "done" : d.state === "예정" ? "" : "warn") +
            '">' +
            stamp(d.day) +
            "</span>",
      )
      .join("") +
    "</div>" +
    (["예정", "완료"].includes(days.findLast((d) => d.state !== "예정")?.state ?? "예정")
      ? ""
      : '<p class="note">최근 일정 · ' +
        esc(days.findLast((d) => d.state !== "예정").state) +
        " — 마지막 저장 결과를 유지합니다.</p>") +
    rounds
      .map((r) => report(r, rounds))
      .reverse()
      .join("") +
    "<h3>정식 시험 누적 결과</h3>" +
    (diff.length
      ? "<p>비교 가능한 " +
        diff.length +
        "회에서 C만 발견한 기업은 " +
        unique(uniqueC).length +
        "곳, C를 통해 추가 조사하고 최종 소개한 기업은 " +
        unique(diff.flatMap((r) => r.extra.filter((s) => r.selected.some((x) => x.symbol === s)))).length +
        "곳입니다.</p>"
      : '<p class="muted">정식 비교 결과를 기다리고 있습니다. 사전 점검은 아래 집계에 포함하지 않습니다.</p>') +
    (flagged
      ? '<p class="note">시험 도중 분석 코드 변경이 감지됐습니다. 회차별 조건을 확인하세요.</p>'
      : "") +
    fold(
      "거래일별 실행 기록",
      table(["미국 거래일", "상태", "선정"], history) +
        '<p class="muted">한국 시각 거래일 다음 날 오전 7시 30분 시작 예정 · 한도나 실행 환경에 따라 일부 회차는 건너뛸 수 있습니다.</p>',
    ) +
    fold(
      "21·63거래일 후속 관측",
      results.length
        ? table(["기업", "기간", "등락", "SPY 대비", "대조군 대비"], results)
        : "관측 대기 · 정식 후보 등록 후 첫 정규장 종가에서 출발해 21·63거래일 뒤 SPY 및 고정 대조 기업과 비교합니다.",
    ) +
    fold(
      "실험 질문과 판정 기준",
      "<p>시장 역추적 C는 A와 B가 놓친 기회를 추가로 찾을까? 새로 찾은 기업과 이미 오른 기업을 구분하고 선제성을 후속 성과로 확인합니다. A′는 같은 백지 질문을 한 번 더 실행하는 비교군입니다.</p><p>경로가 겹치면 각각에 표기합니다. 10거래일 동안은 발굴 과정만 비교하며 수익률 우위는 판정하지 않습니다.</p>",
    )
  );
}
function archive(x) {
  return (
    '<div class="row"><span class="badge">종료 · 통제 시험</span><span>' +
    esc(x.date) +
    '</span></div><div class="intro"><div class="kicker">' +
    esc(x.question) +
    "</div><h2>" +
    esc(x.result) +
    "</h2>" +
    esc(x.note) +
    "</div><h3>조건별 결과</h3>" +
    table(x.headers, x.rows) +
    "<h3>확인된 한계</h3><p>" +
    esc(x.lesson) +
    "</p>"
  );
}
export function render(data, registry = experiments) {
  const tabs = registry.map((x) => '<a href="#' + x.id + '">' + esc(x.name) + "</a>").join("");
  return (
    '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta name="robots" content="noindex"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\';script-src \'unsafe-inline\';base-uri \'none\';form-action \'none\'"><title>투자 연구실 · 실험별 결과</title><style>' +
    asset("style.css") +
    '</style></head><body><main><header><div class="logo"><svg width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M3 21h5l5-14 6 19 4-12h6M3 6h4"/></svg><h1>투자 연구실</h1></div><span>연구개발　/　미국 시장</span></header><nav aria-label="실험 목록">' +
    tabs +
    "</nav>" +
    registry
      .map(
        (x) =>
          '<section data-experiment="' +
          x.id +
          '">' +
          (x.kind === "trial" ? trial(x, data[x.id]) : archive(x)) +
          "</section>",
      )
      .join("") +
    "<footer>공개 시장 자료 기반 연구 · 투자 판단은 직접 합니다.<br>결과 저장 " +
    when(
      Object.values(data)
        .map((v) => v.latest)
        .sort()
        .at(-1),
    ) +
    ' KST　·　<a href="dashboard.html">운영 대시보드 ↗</a></footer></main><script>' +
    asset("client.js") +
    "</script></body></html>"
  );
}
