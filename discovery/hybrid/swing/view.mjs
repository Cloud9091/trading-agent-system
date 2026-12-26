import { esc as e, link, serviceName } from "../report.mjs";
import { publish } from "../store.mjs";
import { report } from "./grade.mjs";
import { readLatest } from "./rank.mjs";

const states = {
  unknown: "확인 불가",
  defense: "방어 주의",
  fragile: "내부 약화",
  recover: "회복 관찰",
  mixed: "혼조",
  heat: "상승 과열",
  bull: "확산 상승",
  new: "신규",
  strengthened: "근거 강화",
  weakened: "근거 약화",
  maintained: "유지",
  expired: "기한 만료",
  rejected: "철회",
  confirmed: "현상 확인",
  suspected: "의심",
  easing: "원인 약화",
  resolved: "해소 근거",
  market: "시장",
  industry: "산업",
  company: "기업",
  return: "재점화",
  event: "사건 발굴",
  follower: "후속주",
};
const label = (k) => states[k] || "미확인";
const pct = (x) => (Number.isFinite(x) ? `${(x > 0 ? "+" : "") + (x * 100).toFixed(1)}%` : "미확인");
const points = (x) => (Number.isFinite(x) ? `${pct(x)}p` : "미확인");
const kst = (x) =>
  x ? `${new Date(x).toLocaleString("sv-SE", { timeZone: "Asia/Seoul" }).slice(0, 16)} KST` : "미확인";
const fold = (title, html, open = false) =>
  `<details ${open ? "open" : ""}><summary>${e(title)}</summary>${html}</details>`;
const line = (key, val) => `<div class="row"><b>${e(key)}</b><div>${e(val || "미확인")}</div></div>`;
const tag = (s) => `<span>${e(s)}</span>`;
function item(x, c) {
  const d = x.data;
  return (
    '<article><div class="flex"><div><h2>' +
    e(x.symbol) +
    "　" +
    e(x.company) +
    "</h2><small>" +
    e(x.theme) +
    " · " +
    e(label(x.route)) +
    " · 최초 상단 선정 " +
    kst(x.firstShown) +
    "</small></div>" +
    tag(label(x.status)) +
    "</div>" +
    "<h3>" +
    e(x.whyNow) +
    "</h3><p>" +
    e(x.mechanism) +
    "</p>" +
    '<div class="bar">' +
    ["5일", "21일", "63일", `21일 ${x.relativeTo} 대비`, "거래대금 5일 / 직전 20일"]
      .map(
        (t, i) =>
          "<div><small>" +
          e(t) +
          "</small><b>" +
          [
            pct(d?.d5),
            pct(d?.d21),
            pct(d?.d63),
            points(x.gap),
            d?.volume ? `${d.volume.toFixed(2)}배` : "미확인",
          ][i] +
          "</b></div>",
      )
      .join("") +
    "</div>" +
    line("남은 기회", x.whyBehind) +
    line("다음 촉매", x.catalyst) +
    line("틀릴 조건", x.invalidate) +
    '<p class="warning">' +
    e(x.verified ? "일부 원문 구절 대조 · 사업성과는 추정" : "원문 자동 대조 미완료 · 조건부 관찰") +
    "　" +
    e(x.uncertainty) +
    "</p>" +
    fold(
      "비교 기업 · 두 기간의 판단 · 근거",
      line("비교", x.alternative) +
        line("1~3개월", x.rotation) +
        line("3~12개월", x.growth) +
        (x.original
          ? line("최초 판단", `${kst(x.first)} · ${x.original.change}`) +
            line("당시 촉매", x.original.catalyst)
          : "") +
        line("판단 변화", x.change) +
        line("다시 확인", x.checkDay) +
        line("상단 선정", x.hints.join(" · ")) +
        (x.contribution ? line("추가 단서", x.contribution) : "") +
        x.reasons
          .map((id) => {
            const r = c.sources.find((a) => a.id === id);
            return r ? `<p>${link(r.url, `${id} · ${r.day}`)} ${e(r.fact)}</p>` : "";
          })
          .join(""),
    ) +
    "</article>"
  );
}
const style = `*{box-sizing:border-box}body{margin:0;background:#f4f6f8;color:#152d3b;font:15px/1.65 system-ui,-apple-system,sans-serif;word-break:keep-all;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}main{max-width:1040px;margin:auto;padding:30px 24px}article,section,main>details{border:1px solid #dce3e9;border-radius:15px;padding:20px 24px;background:white;margin:13px 0}header{color:#edfbff;background:#12374a;padding:24px 26px;border-radius:16px}h1,h2,h3,p{margin:6px 0}h1{font-size:clamp(22px,3.5vw,31px);letter-spacing:-.6px;line-height:1.45;text-wrap:balance}h2{font-size:21px}h3{font-size:17px}header small{color:#bedddf}header p{color:#cfe4ec}b,summary,a{color:#096764}a{text-underline-offset:3px}.flex{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}span{background:#dbf1ed;color:#04675d;border-radius:6px;padding:3px 9px;display:inline-block;font-weight:650;font-size:13px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}.grid section{margin-bottom:0}.bar{display:grid;grid-template-columns:repeat(5,1fr);gap:10px;padding:12px;background:#f0f6f6;border-radius:12px;margin:16px 0}.bar b{display:block;font-size:19px}.row{display:grid;grid-template-columns:110px 1fr;border-top:1px solid #e8edef;padding:8px 0}.warning{background:#fff5e4;color:#774720;padding:10px 14px;border-radius:10px;font-size:14px}small{color:#566d7a;font-size:13px}summary{cursor:pointer;font-weight:650}details{padding:8px 0}details p{margin:8px 0}textarea,button,select,input{width:100%;background:white;color:inherit;border:1px solid #cbd8dc;border-radius:8px;padding:9px;font:inherit;margin:4px 0}button{background:#0a665f;color:white;cursor:pointer}footer{margin:16px 0;color:#556a76;font-size:13px}@media(max-width:690px){main{padding:14px 11px}.grid{grid-template-columns:1fr;gap:0}.row{grid-template-columns:85px 1fr}.bar{grid-template-columns:repeat(2,1fr)}header,article,section,main>details{padding:15px}} `;
function notes(c, slate) {
  const symbols = [...new Set(slate.all.map((x) => x.symbol))];
  if (!symbols.length) return "";
  return fold(
    "내 판단 기록 · 개인용",
    '<p>브라우저에 저장한 기록은 내려받아 로컬 평가에 합칠 수 있습니다. 주문은 전송되지 않습니다.</p><form id="decision"><div class="grid"><select aria-label="기업" name="symbol">' +
      symbols.map((x) => `<option>${e(x)}</option>`).join("") +
      '</select><select aria-label="판단" name="action">' +
      ["관심", "보류", "제외", "매수", "일부 회수", "정리", "근거 확인", "가설 반증"]
        .map((x) => `<option>${x}</option>`)
        .join("") +
      '</select></div><input placeholder="체결한 경우에만 가격 입력" name="price" type="number" min="0.000001" step="any"><textarea maxlength="1000" placeholder="동의한 이유나 보류한 이유" name="note"></textarea><button>기록 저장</button></form><p id="status"></p><button id="download">이 브라우저의 전체 기록 내려받기</button><script>const key="g14-' +
      e(c.id) +
      '",f=document.querySelector("#decision"),msg=document.querySelector("#status");let a=[];try{a=JSON.parse(localStorage.getItem(key)||"[]")}catch{};msg.textContent=a.length+"건";f.onsubmit=ev=>{ev.preventDefault();const r=Object.fromEntries(new FormData(f));if(["매수","일부 회수","정리"].includes(r.action)&&!Number(r.price)){msg.textContent="체결가를 입력하세요";return}a.push({...r,price:Number(r.price)||null,id:key.slice(4),at:new Date().toISOString()});try{localStorage.setItem(key,JSON.stringify(a));msg.textContent=a.length+"건 저장"}catch{msg.textContent="브라우저 저장 제한 · 지금 파일을 내려받으세요"}};document.querySelector("#download").onclick=()=>{let archive=[...a];try{for(const k of Object.keys(localStorage)){if(k!==key&&/^g14-[0-9a-f]{64}$/.test(k))archive.push(...JSON.parse(localStorage.getItem(k)))}}catch{}const b=document.createElement("a");b.href=URL.createObjectURL(new Blob([JSON.stringify(archive)],{type:"application/json"}));b.download="swing-notes.json";b.click();setTimeout(()=>URL.revokeObjectURL(b.href),1000)}</script>',
  );
}
export function render(c, privatePart = null) {
  const personal = !!privatePart,
    slate = personal && c.arms.S ? c.arms.S : c.arms.I;
  const market = c.market,
    top = slate.top.map((key) => slate.all.find((x) => x.identity === key)).filter(Boolean);
  const risks = c.incidents.filter((x) => x.state !== "resolved");
  const open = risks[0];
  const show = (r) =>
    "<p><b>" +
    e(label(r.scope)) +
    " · " +
    e(r.subject) +
    "</b> " +
    tag(label(r.state)) +
    "</p>" +
    line("전제", r.cause) +
    line("관측 근거", r.evidence) +
    line("다음 확인", r.next) +
    line("가격 반응", r.price) +
    (r.links || []).map((url, i) => link(url, `근거 ${i + 1}`)).join(" · ") +
    (r.checked ? "" : "<small>원문 구절 자동 확인 전</small>");
  const signals = privatePart?.pulse;
  return (
    '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>스윙 기회 브리핑</title><style>' +
    style +
    "</style><main>" +
    '<header><div class="flex"><small>SWING　/　' +
    (personal ? "개인 브리핑" : "공개 자료 독립 분석") +
    "　·　" +
    e(serviceName(c.receipt)) +
    "</small><small>" +
    kst(c.personalAt && personal ? c.personalAt : c.issued) +
    "</small></div><h1>" +
    e((personal && c.commentary) || c.headline) +
    "</h1><p>" +
    e(c.expectation) +
    "</p><small>조사 기준 " +
    kst(c.cut) +
    " · 종가 " +
    e(c.day) +
    " (미국 동부) · 연구용</small></header>" +
    (signals?.news?.length
      ? "<small>장중·시간외 속보 단서 " +
        signals.news.length +
        "건 · " +
        kst(signals.observed) +
        " · 하단 관측 기록에서 확인</small>"
      : "") +
    (signals?.stale ? `<div class="warning">${e(signals.stale)}</div>` : "") +
    '<div class="grid"><section><small>시장 국면 · 참고</small><h2>' +
    e(label(market.state)) +
    "</h2><p>" +
    e(
      [c.priorMarket && c.priorMarket !== market.state && `직전 ${label(c.priorMarket)}`, ...market.flags]
        .filter(Boolean)
        .join(" · ") || "추가 경고 없음",
    ) +
    "</p><small>SPY 50일선 대비 " +
    pct(market.gap) +
    " · 참여 " +
    (market.width ?? "–") +
    "/3 · VIX " +
    (market.vix ?? "–") +
    "</small></section>" +
    "<section><small>위험 원인 · " +
    risks.length +
    "건 관찰</small><h2>" +
    e(open?.subject || (c.incidents.length ? "관찰 중인 위험 없음" : "미확인")) +
    "</h2><p>" +
    e(open?.next || c.challenge) +
    "</p></section></div>" +
    (slate.withdrawals.length
      ? '<p class="warning">우선 재검토　' +
        slate.withdrawals.map((x) => e(`${x.symbol} · ${x.change}`)).join(" / ") +
        "</p>"
      : "") +
    (top.length
      ? top.map((x) => item(x, c)).join("")
      : "<article><h2>오늘 새로 올릴 기회가 없습니다</h2><p>" +
        e(c.gaps[0] || c.challenge || "구체적인 수혜 경로나 반증 근거를 기다립니다.") +
        "</p></article>") +
    fold(
      "위험 발생과 해소 근거 · 시세와 별도 판단",
      c.incidents.map(show).join("") +
        (personal ? (c.privateRisks || []).map(show).join("") : "") +
        "<small>시장 경보가 기업의 기회를 자동 취소하지 않습니다. 주기적 관측 사이의 사건은 늦게 확인될 수 있습니다.</small>",
    ) +
    fold(
      `후발주 조사 목록 · ${c.screen.coverage}/${c.screen.total}개 시세 관측`,
      "<p>기존 테마 표본에서 동종 기업보다 덜 오른 종목입니다. 사업 연결은 미확인입니다.</p>" +
        c.screen.followers
          .map((x) =>
            line(
              x.symbol,
              x.group +
                " · 선두 " +
                x.leader +
                " · 21일 동종 대비 " +
                points(x.gap) +
                " · 최근 5일 " +
                pct(x.d5),
            ),
          )
          .join("") +
        slate.all
          .filter((x) => x.omission)
          .map((x) => line(x.symbol, `${x.omission} · ${x.whyNow}`))
          .join(""),
    ) +
    fold(
      "다음 일정과 확인할 근거",
      c.calendar.map((x) => line(x.day, `${x.title} · ${x.watch}`)).join("") +
        c.sources
          .map(
            (x) =>
              "<p>" +
              link(x.url, `${x.id} · ${x.day}`) +
              " " +
              e(x.fact) +
              " <small>" +
              e(
                x.proof?.status === "match"
                  ? "원문 구절 일치"
                  : `대조 미완료 ${x.proof?.reason || x.proof?.status || ""}`,
              ) +
              "</small></p>",
          )
          .join("") +
        c.gaps.map((x) => `<p>${e(x)}</p>`).join(""),
    ) +
    (personal ? privatePart.panel + notes(c, slate) : "") +
    "<footer>기회와 위험을 따로 기록합니다. 가격은 조정 일봉 기준이며 손익은 별도로 평가합니다. 주문 기능은 없습니다.</footer></main></html>"
  );
}
export function materialize(db, status = "", pulse = null) {
  const c = readLatest(db);
  if (!c) return;
  const stats = report(db),
    slate = c.arms.S ?? c.arms.I;
  const marks = db.all("SELECT status,COUNT(*) total FROM swing_marks GROUP BY status");
  const revisions = db.all(
    "SELECT arm,issued,body FROM swing_revisions WHERE arm IN ('I','S') ORDER BY issued DESC LIMIT 20",
  );
  const m = stats.records.filter((x) => x.fixed && x.bull && x.arm === "I" && x.hits !== null);
  const paired = stats.pairs.filter((x) => x.paired).at(-1);
  const panel =
    fold(
      "전문가 비교와 독립 발굴",
      line("판정", status || c.comparisonStatus || "대조 대기") +
        (paired
          ? line(
              "최근 짝 비교",
              "공통 " +
                paired.common.length +
                " · 독립만 " +
                paired.onlyI.length +
                " · 전문가 추가만 " +
                paired.onlyP.length,
            )
          : "") +
        line("독립 후보", c.arms.I.all.map((x) => x.symbol).join(", ")) +
        (c.comparison
          ? line("공통 가설", c.comparison.common.map((x) => x.symbol).join(", ") || "없음") +
            line("독립만", c.comparison.onlyI.map((x) => x.symbol).join(", ") || "없음") +
            line("추가만", c.comparison.onlyP.map((x) => x.symbol).join(", ") || "없음")
          : "") +
        (pulse
          ? line(
              "확보 글 표본",
              `${pulse.claimCount}건 · 종목 직접 언급은 추천이나 선제 발굴 판정에서 제외`,
            ) + line("티커 일치", pulse.matches.join(", ") || "없음")
          : "") +
        "<small>비공개 단서가 없어도 독립 기록은 계속 남습니다.</small>",
    ) +
    fold(
      "가설 변경 이력과 성과",
      line(
        "상승 국면",
        m.length
          ? `${m.filter((x) => x.hits > 0).length} / ${m.length}회 상단 선제 적중 · 21일 만기 기준`
          : "평가 가능한 상승 국면 표본 대기",
      ) +
        line(
          "평가 범위",
          slate.all
            .filter((x) => !c.screen.pool.includes(x.symbol))
            .map((x) => x.symbol)
            .join(", ")
            ? "기존 표본 밖 기업은 가격 성과만 추적합니다. 해당 기업 — " +
                slate.all
                  .filter((x) => !c.screen.pool.includes(x.symbol))
                  .map((x) => x.symbol)
                  .join(", ")
            : "발행 시점 비교군 기준",
        ) +
        stats.outcomes
          .filter((x) => x.arm === "I" || x.arm === "S")
          .slice(-15)
          .map((x) =>
            line(
              `${x.symbol} · ${x.horizon}일`,
              x.status === "gap"
                ? x.reason
                : x.start +
                    " ~ " +
                    x.end +
                    " · " +
                    pct(x.net) +
                    " · SPY 대비 " +
                    points(x.excess) +
                    " · 기간 중 저점 " +
                    pct(x.low),
            ),
          )
          .join("") +
        line(
          "놓친 기업",
          stats.misses
            .filter((x) => x.arm === "I")
            .slice(-5)
            .map((x) => `${x.symbol} ${x.reason}`)
            .join(" · ") || "집계된 사례 없음",
        ) +
        line(
          "만기 평가",
          marks
            .map((x) => `${{ waiting: "대기", done: "완료", gap: "가격 공백" }[x.status]} ${x.total}`)
            .join(" · "),
        ) +
        revisions
          .map((x) => {
            const a = JSON.parse(x.body);
            return line(a.symbol, `${kst(x.issued)} · ${x.arm} · ${label(a.status)} · ${a.change}`);
          })
          .join("") +
        "<small>독립 글과 개인 판단, 실제 기록은 구분합니다. 5·21·63·126·252거래일별로 추적합니다.</small>",
    ) +
    fold(
      "관측과 운영 기록",
      line("마지막 관측", kst(pulse?.observed)) +
        line("모델", `${serviceName(c.receipt)} · ${c.receipt.model}`) +
        line("공개 검색", `${c.receipt.searches}회`) +
        line(
          "원문 자동 대조",
          c.sources.filter((x) => x.proof?.status === "match").length +
            " / " +
            c.sources.length +
            "개 문서 · 인용 구절 기준",
        ) +
        (pulse?.news || []).map((x) => `<p>${link(x.url, x.title)}</p>`).join("") +
        "<small>속보는 자동 분류한 단서입니다. 개별 주장을 검증해야 합니다.</small>",
    );
  publish("public.html", render(c));
  publish("dashboard.html", render(c, { panel, pulse }));
  const at = new Date().toISOString();
  let created = 0;
  for (const arm of Object.keys(c.arms))
    created += db.run("INSERT OR IGNORE INTO swing_delivery VALUES(?,?,?)", c.id, arm, at).changes;
  publish("evaluation.json", JSON.stringify(created ? report(db) : stats, null, 2));
  return c.id;
}
