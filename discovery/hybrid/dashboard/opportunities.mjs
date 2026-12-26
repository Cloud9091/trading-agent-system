import { esc as e, link } from "../report.mjs";

const route = { follower: "후발 수혜", event: "새 사건", revival: "재점화" };
const number = (n, suffix = "%") =>
  Number.isFinite(n) ? (n > 0 ? "+" : "") + n.toFixed(2) + suffix : "자료 부족";
const row = (label, body) => "<dt>" + label + "</dt><dd>" + e(body || "미확인") + "</dd>";
const proof = (p) =>
  p?.status === "match" ? "본문 문구 일치" : p?.status === "headline" ? "제목 일치" : "원문 자동 대조 미완료";
function card(x, selected) {
  const p = x.price;
  const lines = [5, 21, 63]
    .map(
      (n) =>
        "<tr><th>" +
        n +
        "일</th><td>" +
        number(p[n].ret) +
        "</td><td>" +
        number(p[n].spy, "%p") +
        "</td><td>" +
        number(p[n].leader, "%p") +
        "</td><td>" +
        number(p[n].group, "%p") +
        "</td></tr>",
    )
    .join("");
  return `<article class="thesis">
 <div class="eyebrow">${e(route[x.route])} · ${e(x.state)} · ${selected ? (x.conditional ? "조건부 기회" : "검토 후보") : "관찰"}</div>
 <h3>${e(x.symbol)}　${e(x.theme)}</h3>
 <p>${e(x.change)}</p>
 <p class="verdict">${e(x.reason || x.remaining)}</p>
 <p>다음 확인　${e(x.next)} ${e(x.due)}</p>
 <p>반증　${e(x.invalid)}</p>
 <details class="sub"><summary>사업 연결과 가격 근거 보기</summary>
 <dl>${row("지출 주체", x.customer)}${row("수혜 경로", x.chain)}${row("확인된 단계", x.business)}${row("남은 기대", x.remaining)}${row("관심 이동", x.attention)}${row("대안 비교", x.advantage)}
 ${row("1~3개월", x.rotation)}${row("3~12개월", x.growth)}${row("반대 설명", x.counter)}${row("취약점", x.fragility)}</dl>
 <h3>가격 반영도 · ${e(p.end)}</h3>
 <div class="tableWrap"><table><thead><tr><th>거래일</th><th>등락</th><th>SPY 대비</th><th>선두 대비</th><th>동종 대비</th></tr></thead><tbody>${lines}</tbody></table></div>
 <p>발표 직전 거래일 ${e(p.around.from)}부터 종목 ${number(p.around.company)} · SPY ${number(p.around.index)}</p>
 <small>선두 ${e(x.leader || "미지정")} · 동종군 ${e(p.groupId || "미지정")} · 최근 5일 평균 거래대금 ${x.volume?.dollarVolume5 ? "약 $" + x.volume.dollarVolume5.toLocaleString("en-US") : "미확인"} · ${x.volume?.revision === "provisional" ? "마지막 종가 잠정치 포함" : "조정 일봉 기준"}</small>
 <p>재무 비교 ${x.finance.status === "ok" ? "가능" : "미확인"} · ${e(x.eventDate)} ${link(x.sourceUrl, "사건 원문")} · ${proof(x.eventProof)}</p>
 ${x.evidence.map((a) => "<p>" + e(a.fact) + " " + link(a.url, e(a.day)) + " · " + proof(a.proof) + "</p>").join("")}
 </details></article>`;
}
export function opportunities(r) {
  if (!r) return "";
  const other = r.ranked.filter((x) => !r.top.some((y) => y.link === x.link));
  return `<section class="discovery"><div class="eyebrow">독립 조사 · 개발용 시험</div>
 <h2>${r.top.length ? "먼저 볼 기업 " + r.top.length + "곳" : "선제 기회로 선정한 기업이 없습니다"}</h2>
 ${r.alerts.map((x) => '<p class="verdict">' + e(x.symbol) + " · 기존 가설 재검토　" + e(x.invalid) + "</p>").join("")}
 ${r.pending.map((x) => "<p>" + e(x.symbol) + " · 새 근거 대기　" + e(x.next) + "</p>").join("")}
 ${!r.top.length && other.length ? "<p>" + e(other[0].symbol) + " · " + e(other[0].reason) + "</p>" : ""}
 ${r.top.map((x) => card(x, true)).join("")}
 ${r.compare ? "<small>" + e(r.compare) + "</small>" : ""}
 <details class="sub"><summary>관찰 기업 ${other.length}곳과 경로별 조사 결과</summary>
 ${other.map((x) => card(x, false)).join("")}
 ${r.excluded.map((x) => "<p>" + e(x.symbol) + " · " + e(x.reason) + "</p>").join("")}
 <dl>${r.findings.map((x) => row(route[x.route], x.result)).join("")}</dl>
 <small>공개 기사 중 확인할 단서 ${r.questions}건 · 제목만으로는 기업 수혜를 확정하지 않습니다.</small>
 </details>
 <small>${e(r.gaps.join(" · "))}　판단 기준 ${e(r.cut.slice(0, 16).replace("T", " "))} UTC</small>
 </section>`;
}
