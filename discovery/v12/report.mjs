import { renameSync, writeFileSync } from "node:fs";
import { edition } from "./edition.mjs";
import { lenses, scenarioKey } from "./research.ts";
import { root } from "./store.ts";

process.umask(0o077);
const { key, item: p } = edition();
const { rows, proposals } = p;
const safeText = (v) =>
  String(v ?? "미확인")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const link = (url, txt) =>
  url?.startsWith("https://")
    ? `<a target="_blank" rel="noreferrer" href="${safeText(url)}">${safeText(txt)} ↗</a>`
    : "자료 없음";
const ideas = (c) => [...c.ideas.routes, ...(c.alternative?.route ? [c.alternative.route] : [])];
const total = proposals.flatMap(ideas);
const firms = rows.flatMap((c) => c.companies);
const count = (f) => new Set(firms.filter(f).map((c) => c.symbol)).size;
const state = { study: "추적", hold: "보류", reject: "기각" };
const roles = {
  leader: "선도 후보",
  challenger: "후발 후보",
  supplier: "공급 후보",
  alternative: "대체재 후보",
  turnaround: "흑자 전환 가설",
  discovered: "뉴스 추가 탐색",
};
const pc = (n) => (n > 0 ? "+" : "") + n.toFixed(1);
function company(c) {
  const f = c.financial;
  return `<tr><th>${safeText(c.symbol)}<small>${safeText(roles[c.role])}</small></th>
 <td>${c.filing ? link(c.filing.url, c.filing.partial ? "10-K 일부" : "10-K") : "본문 없음"}<small>${c.filing ? safeText(c.hits.join(", ") || "용어 미검출") : "미확인"}</small></td>
 <td>${f ? `${link(f.current.url, f.current.end)}<small>매출 ${pc(f.salesChange)}% · 순이익률 ${pc(f.marginChange)}%p${f.turnedPositive ? " · 분기 흑자 전환" : ""}</small>` : "미확인"}</td>
 <td>${safeText(c.assessment.reason)}</td></tr>`;
}
function detail(c, i) {
  const r = c.r,
    a = c.review;
  const shared = rows.filter((y) => y !== c && y.knowledge.some((id) => c.knowledge.includes(id)));
  return `<details id="r${c.key}" ${i === 0 ? "open" : ""}><summary><span>${safeText(lenses[r.lens])}</span> <strong>${safeText(r.topic)}</strong> <em>${state[a.verdict]} · ${c.companies.length}곳</em></summary>
 <article><small>${link(c.url, c.group)} · G1.1 가정일 ${safeText(c.day)} · ${c.signals.news}개 기사 단서</small>
 <h3>${safeText(r.question)}</h3><p>${safeText(r.mechanism)}</p>
 <aside><b>판단 근거</b>　${safeText(a.weakest)}<br><b>다른 설명</b>　${safeText(a.counter)}<br><b>가설을 가를 지표</b>　${safeText(a.distinguish)}</aside>
 ${c.contracts.map((x) => `<p>${link(x.url, `${x.available.slice(0, 10)} 이전 발표`)}　${safeText(x.detail)}</p>`).join("")}
 <div class="pair"><div><b>1–3개월</b><br>${safeText(a.rotation)}</div><div><b>3–12개월</b><br>${safeText(a.growth)}</div></div>
 <p><b>기각 조건</b>　${safeText(r.invalid)}</p>
 <div class="scroll"><table><thead><tr><th>조사 대상</th><th>사업 설명 일치</th><th>전사 실적 · 전분기 대비</th><th>기업 심사</th></tr></thead><tbody>${c.companies.map(company).join("")}</tbody></table></div>
 <p>지지 검색　${safeText(r.query)}<br>반박 검색　${safeText(r.counterQuery)}<br>공시 검색　${safeText(r.terms.join(" / "))}</p>
 <small>${c.news.map((x, i) => link(x.url, `기사 ${i + 1}`)).join("　") || "검색 조건을 통과한 기사 없음"}</small>
 ${shared.length ? `<p>같은 제품 근거를 사용한 가설　${shared.map((y) => safeText(y.r.topic)).join(" · ")}</p>` : ""}
 </article></details>`;
}
const byLens = Object.entries(lenses)
  .map(([k, title]) => {
    const n = total.filter((r) => r.lens === k).length;
    return `<div class="line"><b>${title}</b><div class="track"><div style="width:${(100 * n) / Math.max(1, proposals.length)}%"></div></div><span>${n}</span></div>`;
  })
  .join("");
const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'"><title>수혜 가설과 기업 조사 · G1.2</title>
<style>*{box-sizing:border-box}body{font:16px/1.7 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",sans-serif;background:#f1f4f5;margin:0;color:#162e42;word-break:keep-all;overflow-wrap:anywhere}main{max-width:1020px;margin:auto;padding:35px 20px 90px}header{padding:clamp(18px,4vw,40px);background:#102e46;color:#fff;border-radius:18px}header b{color:#77dcca}h1{font-size:clamp(24px,3.5vw,35px);line-height:1.34}h2{font-size:21px;margin:32px 0 12px}h3{font-size:19px}header p{color:#d7e3ef;margin:0}details,.box{background:white;border:1px solid #d7e1e6;border-radius:12px;margin:10px 0;padding:16px 20px}summary{cursor:pointer}summary span,a{color:#007266}summary span{margin-right:12px}summary em{font-size:14px;float:right;color:#785223;font-style:normal}article{border-top:1px solid #dae2e7;margin-top:14px;padding-top:18px;font-size:15px}aside{padding:16px;background:#fff5e5;border-radius:9px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:16px}.pair>div{border-radius:9px;background:#eaf5f4;padding:16px}.line{display:grid;grid-template-columns:110px 1fr 30px;align-items:center;gap:12px;font-size:14px}.track{background:#edf2f4;border-radius:6px;overflow:hidden}.track div{height:9px;background:#09867e}.line span{text-align:right}small,footer{display:block;color:#556e80;font-size:13px;font-weight:400}footer{margin-top:32px}.scroll{overflow:auto}table{border-collapse:collapse;width:100%;min-width:550px;text-align:left;font-size:14px}td,th{padding:10px;border-bottom:1px solid #dbe4e5}thead{background:#f4f7fa}summary:hover{color:#007266}@media(max-width:680px){main{padding:12px}details{padding:12px}summary em{display:block;float:none}.pair{grid-template-columns:1fr}article{font-size:14px}}</style><main>
<header><b>G1.2　/　비공개 사후 조사　·　${p.end.slice(0, 10)} 기준</b>
<h1>${proposals.length}개 사건에서 가설 ${total.length}개를 찾고<br>${rows.length}개를 심층 조사했습니다</h1>
<p>추적 ${rows.filter((x) => x.review.verdict === "study").length}건 · 보류 ${rows.filter((x) => x.review.verdict === "hold").length}건 · 기각 ${rows.filter((x) => x.review.verdict === "reject").length}건. 조사한 ${count(() => true)}개 기업 중 ${count((c) => c.hits.length)}곳에서 관련 공시 용어가 발견됐습니다. 제품 언급만으로 주문이나 이익 증가를 확정할 수 없습니다.</p></header>
<h2>어디서 근거가 끊겼나</h2><div class="box">공시 본문 ${count((c) => c.filing)}개 기업 · 비교 가능한 분기 자료 ${count((c) => c.financial)}개 기업 · 기사에서 추가한 기업 ${count((c) => c.role === "discovered")}곳. 기업별 실제 수혜와 시장 반영도는 별도 심사가 필요합니다. 모의 편입과 주문은 실행하지 않습니다.<p>당시의 원사건과 이후에 조사한 자료를 함께 표시합니다. 아래 날짜는 실제 발행 이력이 아닙니다. 성과 검증에는 사용하지 않습니다.</p></div>
<h2>심층 조사와 반론</h2>${rows.map(detail).join("")}
<h2>어떤 관점이 많았나</h2><div class="box">${byLens}<p>가설별 집계입니다. 같은 사건에서 나온 가설이나 같은 기업 근거는 독립된 성공 사례로 세지 않습니다. 보충 조사 기권 ${proposals.filter((c) => c.alternative && !c.alternative.route).length}건.</p></div>
<h2>사건별 가설과 조사 대기 목록</h2>${proposals
  .map(
    (c) =>
      `<details><summary>${safeText(c.group)} · ${safeText(c.day)} · ${ideas(c).length}개</summary><article><small>기존 주제　${safeText(c.topic)}</small>${ideas(
        c,
      )
        .map(
          (r) =>
            `<p><b>${rows.some((y) => y.key === scenarioKey({ id: c.source }, r)) ? "심층 조사" : "대기"} · ${lenses[r.lens]}</b>　${safeText(r.topic)}<br>${safeText(r.mechanism)}<br>확인 질문　${safeText(r.question)}</p>`,
        )
        .join(
          "",
        )}<small>보충 검토　${safeText(c.alternative?.reason ?? "비활성")}</small></article></details>`,
  )
  .join("")}
<footer>기초 사건 대기 ${p.wait.length}건 · 자료 응답 ${p.source.receipts.length}개 · 요청 결측 ${p.source.gaps.length}건 · 모델 응답 ${p.receipts.length}개 · ${key.slice(0, 14)}<br>공시 용어는 사업 설명 첫 페이지의 문구 일치로 찾습니다. 기업 역할은 잠정 분류이며 시장 순위를 검증하지 않았습니다. 전사 실적은 계절성을 조정하지 않았습니다. 자동 검색과 별도로 검토한 계약 발표는 원문을 연결했습니다.</footer></main></html>`;
for (const path of [`runs/${key}.html`, "report.html"]) {
  const tmp = new URL(`${path}.${process.pid}`, root);
  writeFileSync(tmp, html, { flag: "wx", mode: 0o600 });
  renameSync(tmp, new URL(path, root));
}
console.log({
  events: proposals.length,
  ideas: total.length,
  studies: rows.length,
  firms: count(() => true),
  matches: count((c) => c.hits.length),
});
