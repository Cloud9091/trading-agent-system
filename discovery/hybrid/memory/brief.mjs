import { existsSync, readFileSync } from "node:fs";
import { esc, link, serviceName } from "../report.mjs";
import { publish, root } from "../store.mjs";
import { history, label, paths, sources } from "./watch.mjs";

const names = { rotation: "1~3개월", growth: "3~12개월" };
function state(row, h) {
  const v = row.edges[h].state;
  return `<span class="${v}">${label[v]}</span>`;
}
export function panel({ p, versions, docs, checks }, collapsed = false) {
  const last = versions.at(-1);
  const firstExpiry = docs.flatMap((d) =>
    Object.entries(last.edges)
      .filter(([, edge]) => edge.refs.includes(d.id))
      .map(([h]) =>
        Math.min(
          Date.parse(d.day) + (h === "rotation" ? 90 : 365) * 86400000,
          d.until ? Date.parse(d.until) + 86400000 : Infinity,
        ),
      ),
  );
  const soon = firstExpiry.length ? new Date(Math.min(...firstExpiry)).toISOString().slice(0, 10) : null;
  const lines = docs
    .map((doc) => {
      const entry = versions.find((x) => x.source === doc.id);
      const before = versions.find((x) => x.seq === entry?.parent);
      const changed =
        entry && before
          ? Object.keys(names).filter((h) => entry.edges[h].state !== before.edges[h].state)
          : [];
      return `<li><header>${link(doc.url, doc.day)}　${changed.map((h) => `${names[h]}　${state(before, h)} → ${state(entry, h)}`).join(" · ") || (entry ? "근거 갱신" : "판단 유지")}</header>
 <p>${esc(doc.skip ?? entry?.reason ?? doc.reason)}</p>
 ${doc.quote ? `<small>원문에서 대조한 구절　<q>${esc(doc.quote)}</q></small>` : ""}
 <small>수집 ${esc(doc.observed.slice(0, 16).replace("T", " "))} UTC ${entry ? ` · 버전 ${versions.indexOf(entry) + 1}` : ""}</small></li>`;
    })
    .join("");
  const details = checks
    .map((x) => {
      const receipt = x.status === "done" && x.detail ? JSON.parse(x.detail) : null;
      return `<small>${receipt ? `${serviceName(receipt.receipt)} ` : ""}후속 조사　${receipt ? `공식 자료 후보 ${receipt.answer.articles.length}건 · 웹 도구 ${receipt.receipt.searches}회` : ({ ready: "대기", budget: "한도 대기", unknown: "사용량 확인 필요", superseded: "새 판단으로 대체", running: "실행 중" })[x.status]}</small>`;
    })
    .join("");
  return `<article><header>${esc(p.symbol)}　/　${esc(p.product)}　 ·　 v${versions.length}</header>
 <small>${esc(p.role)} · 원사건 공통 질문</small><h2>${esc(p.question || p.thesis)}</h2>
 <div class="pair">${Object.keys(names)
   .map(
     (h) =>
       `<section>${names[h]}　${state(last, h)}<small>정기 검토 기준일 ${new Date(last.edges[h].reviewMs).toISOString().slice(0, 10)}</small></section>`,
   )
   .join("")}</div>
 ${soon ? `<small>가장 먼저 만료되는 개별 근거　${soon} · 만료 시 해당 근거를 제외하고 다시 판단합니다.</small>` : ""}<p><b>최근 판단</b>　${esc(last.source || versions.length > 1 ? last.reason : p.initial)}</p>
 <p><b>다음 확인</b>　${esc(last.next)}</p>
 <details ${!collapsed && docs.length ? "open" : ""}><summary>저장한 가설과 변경 이력</summary>
 <p>${link(p.event.url, "시작 사건")}　${esc(p.thesis)}</p><p><b>최초 판단</b>　${esc(p.initial)}</p>
 <p><b>기존 반론</b>　${esc(p.counter)}</p><p><b>기각 조건</b>　${esc(p.invalid)}</p>
 <ol>${lines}</ol>
 ${versions
   .slice(1)
   .filter((x) => !x.source)
   .map((x) => `<small>${esc(x.recorded.slice(0, 10))} · ${esc(x.reason)} · ${esc(x.summary)}</small>`)
   .join("")}
 ${details}</details></article>`;
}

export function watchCases(db) {
  return paths(db)
    .map((p) => ({
      p,
      versions: history(db, p.id),
      docs: sources(db, p.id),
      checks: db.all("SELECT status,detail FROM jobs WHERE path=? AND kind='deep' ORDER BY rowid", p.id),
    }))
    .sort((a, b) => b.versions.length - a.versions.length);
}
export function briefing(db) {
  const cases = watchCases(db);
  const calls = db.all("SELECT status,usage FROM calls");
  const newTokens = calls.reduce((s, c) => {
    const u = JSON.parse(c.usage);
    return s + (u?.input_tokens ?? u?.input ?? 0) - (u?.cached_input_tokens ?? 0);
  }, 0);
  const pending = db.get("SELECT COUNT(*) n FROM jobs WHERE kind='notice' AND status!='done'").n;
  const latest = cases
    .filter((x) => x.versions.length > 1)
    .sort((a, b) => b.versions.at(-1).seq - a.versions.at(-1).seq)[0];
  const count = cases.reduce((n, x) => n + x.versions.length - 1, 0);
  const at = cases
    .flatMap((c) => [c.versions.at(-1).recorded, ...c.docs.map((x) => x.observed)])
    .sort()
    .at(-1);
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'"><title>가설 추적 · G1.3</title><style>
 *{box-sizing:border-box}body{margin:auto;max-width:940px;background:#f3f4ef;color:#153938;padding:5vw 3vw;font:16px/1.65 system-ui,sans-serif;word-break:keep-all;overflow-wrap:anywhere}h1,h2{line-height:1.36;letter-spacing:-.04em}header,b,a,summary{color:#086459;font-weight:700}header,summary,small,footer{font-size:14px}article{border-top:4px solid #14655c;background:white;padding:clamp(16px,3vw,32px);margin:24px 0;border-radius:6px}.pair{display:flex;gap:10px;flex-wrap:wrap}section{flex:1 1 235px;background:#f1f7f5;padding:12px}small,footer{color:#536767;display:block}span{font-weight:750}.conflict,.challenged,.stale{color:#994213}.supported{color:#047867}ol{list-style:none;padding:0}li{border-top:1px solid #d7e1dc;padding:17px 0}summary{cursor:pointer}q{font-family:Georgia,serif}</style>
 <header>G1.3　 /　 비공개 가설 추적　 ·　 마지막 관측 ${esc(at?.slice(0, 16).replace("T", " "))} UTC</header>
 <h1>${count ? `${esc(latest.p.symbol)}　${esc(latest.versions.at(-1).summary)}` : "다음 증거를 기다리는 가설"}</h1>
 <p>기업·제품 경로 ${cases.length}개　판단 기록 추가 ${count}건　처리 대기 ${pending}건</p>
 <small>기존 판단에 새로 대조한 자료의 영향을 표시합니다. 발표일이 최초 조사보다 앞선 자료도 수집 시점부터 반영합니다. 당시 실시간 예측 성적은 산출하지 않았습니다.</small>
 ${cases.map((x) => panel(x)).join("")}
 <footer>P2 누적 모델 요청 ${calls.length}회 · 확인된 새 입력 ${newTokens.toLocaleString("en-US")}토큰 · 미정산 ${calls.filter((c) => c.status !== "ok").length}회<br>단기 90일, 장기 365일 동안 발표를 반영합니다. 실적과 주문·공급 제약은 서로 다른 근거입니다. 주가 반영도와 매매 판단은 포함하지 않습니다.</footer></html>`;
}
export function present(db) {
  const url = new URL("watch.html", root);
  const html = db.tx(() => briefing(db));
  if (existsSync(url) && readFileSync(url, "utf8") === html) return false;
  publish("watch.html", html);
  return true;
}
