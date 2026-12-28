export const serviceName = (receipt) =>
  ({ claude: "Claude", gemini: "Gemini", chatgpt: "ChatGPT" })[receipt?.provider] ?? "Codex";
export const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const n = (x) => (Number.isFinite(x) ? x.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "미집계");
export function link(url, label) {
  try {
    const u = new URL(url);
    if (u.protocol === "https:" && !u.username && !u.password)
      return `<a href="${esc(u.href)}" rel="noreferrer">${esc(label || u.hostname)} ↗</a>`;
  } catch {}
  return "주소 확인 불가";
}
function contractTerms(quote) {
  if (/\b(?:not|no|without|non-binding)\b/i.test(quote)) return "";
  if (/\b(?:with certain conditions|subject to|conditional)\b/i.test(quote)) return "조건부 약정 표현";
  if (/\bup to\b/i.test(quote)) return "상한 표현 · 매출 미확정";
  if (/\b(?:a minimum of|minimum purchase)\b/i.test(quote)) return "최소 물량·금액 표현 · 매출 인식 별도";
  return "";
}
function evidence(c) {
  const p = c.proof,
    found = p.status === "match";
  const where = found
    ? `${p.via ?? p.kind} · ${p.kind === "pdf" ? `${p.at.page}쪽 · ` : ""}본문 위치 ${p.at.offset}${p.reason ? ` · ${p.reason}` : ""}`
    : [
        p.reason ?? (p.status === "domain" ? "출처 범위 밖" : "문구 불일치"),
        p.section,
        c.cited && "검색 도구가 연 자료",
      ]
        .filter(Boolean)
        .join(" · ");
  return `<li><b class="${found ? "yes" : "no"}">${found ? "문구 일치" : "미확인"}</b>　${link(c.url)} · ${esc(where)}
 <small>${c.round}차 조사 · ${esc(c.locator)}</small>${found ? `<q>${esc(c.quote)}</q> <b>${contractTerms(c.quote)}</b>` : ""}</li>`;
}
function company({ symbol, values: v, role }) {
  const a = v?.current,
    b = v?.previous;
  return `<li><strong>${esc(symbol)}</strong>　${esc(role)}
 ${
   v
     ? `<small>${link(b.url, b.end)} → ${link(a.url, a.end)} · 백만 달러</small>
 매출 ${n(b.sales / 1e6)} → ${n(a.sales / 1e6)}　 순이익 ${n(b.profit / 1e6)} → ${n(a.profit / 1e6)}　 순이익률 ${n(b.margin)}% → ${n(a.margin)}%`
     : "<small>비교할 공시 부족</small>"
 }</li>`;
}
function usage({ rounds, critic }) {
  return (
    rounds
      .map(({ receipt: r }, i) => {
        const u = r.usage,
          c = u?.cached_input_tokens;
        return `<small>${serviceName(r)} ${i + 1}차 · 웹 ${n(r.searches)}회 · 새 입력 ${n(u?.input_tokens - c)} · 캐시 입력 ${n(c)} · 출력 ${n(u?.output_tokens)} · ${n(r.elapsedMs / 1000)}초</small>`;
      })
      .join("") +
    (critic
      ? `<small>독립 검토 · 입력 ${n(critic.receipt.usage?.input)} · 출력 ${n(critic.receipt.usage?.output)}</small>`
      : "")
  );
}
const line = (title, x) => (x ? `<dt>${title}</dt><dd>${esc(x)}</dd>` : "");
export function card(c, index) {
  const { event: e, rounds, firms, claims, gaps } = c;
  const a = rounds[0]?.answer,
    b = rounds[1]?.answer,
    r = c.critic?.answer;
  const found = claims.filter((x) => x.proof.status === "match");
  const change = b
    ? found.some((x) => x.round === 2)
      ? b.thesis
      : "새로 확인된 원문이 없어 후속 검색의 주장은 보류합니다."
    : null;
  const profitable = firms.filter((f) => f.values?.turnedPositive).map((f) => f.symbol);
  const why = !a
    ? null
    : claims.some((x) => x.round === 1 && x.proof.status !== "match") || !found.length
      ? "첫 조사에서 원문이 확인되지 않은 단서가 있습니다."
      : a.reason;
  const caution =
    claims.length > found.length
      ? `미확인 자료 ${claims.length - found.length}건은 검토 근거에서 제외했습니다.`
      : "";

  return `<article><header>0${index + 1}　 ${esc(e.id)}　 <b class="${r?.interest === "watch" ? "yes" : "no"}">${({ watch: "산업 추적", wait: "판단 보류", reject: "가설 기각" })[r?.interest] ?? "검토 미완료"}</b></header>
 <h2>${esc(r?.verdict || "검토된 결론이 없습니다.")}</h2>
 <small class="no">${esc(caution)}</small><p>${link(e.url, e.day)}　${esc(e.event)}</p>
 <small>탐색 가설 · 계약 수치와 공급 관계는 원문 대조 항목에서 확인된 범위만 근거로 삼습니다.</small><dl>${line("첫 가설", a?.thesis)}${line("전파 경로", a?.mechanism)}${line("새 질문", a?.question)}${line("질문의 이유", why)}${line("후속 조사", change)}${line("재무 확인", profitable.length ? `${profitable.join(", ")} 전사 분기 순이익이 흑자로 전환됐습니다.` : null)}</dl>
 <aside><dl>${line("반대 설명", r?.counter || a?.competing)}${line("남은 공백", r?.missing)}${line("다음 확인", r?.next)}${line("1~3개월", (b || a)?.rotation.replace(/^1~3개월\s*(내|간)?\s*/, ""))}${line("3~12개월", (b || a)?.growth.replace(/^3~12개월\s*(내|간)?\s*/, ""))}${line("기각 조건", (b || a)?.invalid)}</dl></aside>
 ${ideaSummary(c.selection)}
 ${firms.length ? `<h3>기업 후보와 전사 실적</h3><small>역할은 조사 가설입니다. 전사 실적만으로 특정 제품의 이익 기여를 알 수 없습니다.</small><ul>${firms.map(company).join("")}</ul>` : ""}
 <h3>원문 대조　${found.length} / ${claims.length}</h3>
 <small>독립 검토자는 같은 자료로 반론을 작성했습니다. 별도 출처를 추가하지 않았습니다.</small>
 <ul>${claims.map(evidence).join("")}</ul>
 ${gaps.map((x) => `<p class="no">${esc(x)}</p>`).join("")}
 <details><summary>조사 사용량 · 토큰</summary>${usage(c)}</details></article>`;
}
export function render(run, key) {
  return `<!DOCTYPE html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'"><title>산업 가설 조사 · G1.3</title>
 <style>*{box-sizing:border-box}body{background:#f3f4ef;color:#122e32;font:16px/1.65 system-ui,sans-serif;margin:auto;max-width:1360px;padding:4vw;word-break:keep-all;overflow-wrap:anywhere}header,summary,small,p,footer{color:#4e6264;font-size:14px}small{display:block;margin:5px 0}header{letter-spacing:.09em;text-transform:uppercase;font-weight:600}h1,h2{letter-spacing:-.04em;line-height:1.36}h1{font-size:clamp(30px,4vw,48px);margin:10px 0}h3{margin-bottom:6px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,470px),1fr));gap:22px;margin:28px 0}article{background:#fff;padding:clamp(18px,3vw,36px);border-top:4px solid #195450;border-radius:5px}a,.yes,dt{color:#03685b}.no{color:#99450b}aside{background:#f1f7f5;padding:3px 16px;border-radius:6px}dl{display:grid;grid-template-columns:5.4em 1fr;gap:12px}dt{font-size:14px;font-weight:700}dd{margin:0}ul{list-style:none;padding:0}li{padding:12px 0;border-top:1px solid #e4eae6;font-size:15px}summary{cursor:pointer}q{font-family:Georgia,serif}footer{padding-bottom:30px}</style>
 <header>G1.3　/　비공개 조사 기록　 ·　 ${esc(run.created.slice(0, 16).replace("T", " "))} UTC</header>
 <h1>다음 수요는 어디로 이어질까?</h1>
 <p>사건 이후 공개된 자료를 포함한 사후 조사입니다. 추적은 산업 가설에 대한 판단입니다. 주가 반영도와 매매 시점은 평가하지 않았습니다.</p>
 <main>${run.cases.map(card).join("")}</main>
 <footer>원문에서 짧은 인용의 위치만 대조했습니다.　기록 ${esc(key.slice(0, 14))}</footer></html>`;
}

const reviewLabel = {
  held: "판단 유보",
  missing: "미응답",
  empty: "빈 응답",
  conflict: "서로 다른 중복 응답 · 불명확",
  notRun: "미실시",
};
const joined = (...parts) =>
  parts
    .filter((x) => x?.trim())
    .map(esc)
    .join(" · ");
const textStatus = (e) =>
  e.text === "not-found"
    ? "문구 불일치"
    : e.text === "domain"
      ? "대조 범위 밖"
      : `원문 미대조${e.reason ? " · " + e.reason : ""}`;
function facts({ verification: v, product }) {
  const seen = new Map();
  for (const e of v.evidence) {
    const id = JSON.stringify([e.url, e.quote]);
    const old = seen.get(id);
    if (!old || e.attributed || (e.text === "match" && old.text !== "match")) seen.set(id, e);
  }
  const rows = [...seen.values()];
  const found = rows.filter((e) => e.text === "match");
  const level = {
    transaction: "거래 확인",
    attributed:
      "문구 일치 · 모델이 연결" +
      (product &&
      v.evidence.some((x) => x.attributed) &&
      v.evidence.every((x) => !x.attributed || x.scope === "company")
        ? " · 기업 단위만 연결, 제품 미확인"
        : ""),
    eventOnly: "사건 문구만 확인",
    unverified: "확인한 사실 없음",
  }[v.status];
  const unread = rows.filter((e) => e.text !== "match");
  return (
    esc(level) +
    found.map((e) => `<br>${link(e.url)} <q>${esc(e.quote)}</q>`).join("") +
    (unread.length ? `<br>${joined(...new Set(unread.map(textStatus)))}` : "")
  );
}
function rebuttal(x, stage) {
  if (x.review) return { counter: esc(x.review.counter), next: joined(x.review.next) };
  const state = x.reviewState;
  if (!state) return { counter: esc(stage), next: "" };
  if (state.status === "noNext") return { counter: joined(state.counter, state.reason), next: "" };
  // The label of an unanswered item never looks like a completed review.
  const reason =
    state.status === "held" ? state.reason.replace(/^\s*판단 유보\s*[:·]?\s*/, "") : state.reason;
  return {
    counter: ["held", "notRun"].includes(state.status)
      ? joined(reviewLabel[state.status], reason)
      : esc(reviewLabel[state.status]),
    next: joined(state.next),
  };
}
export function ideaSummary(packet) {
  if (!packet) return "";
  const item = (x) => {
    const r = rebuttal(x, "기업별 반론 미실시");
    const before = x.before?.trim() ? `${esc(x.before)} → ` : "";
    return `<li><b>${esc(x.symbol || "미정")} · ${esc(x.product || "기업 전체")}</b>
 <p>관찰 가설　${esc(x.capture || x.reason)}</p>
 <p>${before}${esc(x.surprise)}　${esc(x.remaining)}</p>
 <small>근거 확인　${facts(x)}</small>
 <small>미확인 전제　${esc(x.unconfirmed?.trim() || "기재 없음")}</small>
 <small>반론　${r.counter}</small>
 <small>다음 확인　${r.next || joined(x.trigger, x.due)} · 반증　${esc(x.invalid)}</small></li>`;
  };
  const stats = packet.reviewStats;
  const counts = stats && {
    "확인 사항 미기재": stats.noNext,
    유보: stats.held,
    "응답 불완전": stats.missing + stats.empty + stats.conflict,
    미실시: stats.notRun,
  };
  const summary = stats
    ? `<small>${[`반론 ${stats.reviewed} / ${stats.total}`]
        .concat(
          Object.entries(counts)
            .filter(([, n]) => n)
            .map(([name, n]) => `${name} ${n}`),
        )
        .join(" · ")}</small>`
    : "";
  const related = packet.ideas.filter((x) => x.role !== "candidate");
  const aside = (x) => {
    const r = x.review || x.reviewState ? rebuttal(x, "") : null;
    return `<li>${esc(x.symbol)} · ${esc({ comparisonOnly: "비교 전용", lead: "추가 조사", rejected: "제외" }[x.role])}　${esc(x.reason)}${r ? `<small>반론　${r.counter}${r.next ? ` · 다음 확인　${r.next}` : ""}</small>` : ""}</li>`;
  };
  return `<article><header>기업별 판단</header><h3>단기 후보 ${packet.candidates.length}곳</h3>${summary}
 ${packet.candidates.length ? `<ul>${packet.candidates.map(item).join("")}</ul>` : "<p>추가 근거를 기다립니다.</p>"}
 ${packet.growth.length ? `<details><summary>장기 가설 ${packet.growth.length}건</summary><ul>${packet.growth.map(item).join("")}</ul></details>` : ""}
 ${related.length ? `<details><summary>대안과 미선정 이유 ${related.length}건</summary><ul>${related.map(aside).join("")}</ul></details>` : ""}</article>`;
}
