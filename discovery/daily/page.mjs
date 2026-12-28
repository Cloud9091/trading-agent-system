import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { home } from "./db.mjs";
import { standing } from "./lanes.mjs";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const span = { rotation: "1~3개월", growth: "3~12개월" };
const stage = { emerging: "태동", spreading: "확산", crowded: "과열", fading: "소진" };
const laneName = {
  explore: "백지 탐색",
  story: "이야기 갈래",
  market: "시장 역추적",
  again: "백지 탐색 한 번 더",
};
const why = {
  demand: "수요 변화",
  technology: "기술 변화",
  policy: "정책",
  supply: "공급 제약",
  flow: "자금 이동",
  company: "한 회사의 일",
  unexplained: "원인 불명",
};
const pct = (x) => (x == null ? "미확인" : `${x > 0 ? "+" : ""}${x}%`);
const kst = (t) =>
  new Date(t).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" });

export function usage(db, round) {
  return db.all("SELECT * FROM calls WHERE round=? ORDER BY id", round).map((c) => {
    const r = JSON.parse(c.receipt ?? "null");
    return {
      lane: c.lane,
      status: c.status,
      minutes: c.finished
        ? Number(((Date.parse(c.finished) - Date.parse(c.started)) / 60000).toFixed(1))
        : null,
      input: r?.usage?.input_tokens ?? 0,
      cached: r?.usage?.cached_input_tokens ?? 0,
      output: r?.usage?.output_tokens ?? 0,
      searches: r?.searches ?? 0,
      queries: r?.trail?.queries.length ?? 0,
      shown: r?.trail?.shown.length ?? 0,
      read: r?.trail?.read.length ?? 0,
    };
  });
}
const cite = (evidence) => (text) =>
  esc(text).replace(/\[(e\d+(?:\s*,\s*e\d+)*)\]/g, (_, ids) =>
    ids
      .split(/\s*,\s*/)
      .map((id) => {
        const e = evidence.find((x) => x.id === id);
        if (!e) return "";
        const mark = `<small class="${e.label === "원문 일치" ? "ok" : e.label === "미대조" ? "rep" : "inf"}" title="${esc(e.text)}">${e.label}</small>`;
        return e.url ? `<a href="${esc(e.url)}" rel="noreferrer">${mark}</a>` : mark;
      })
      .join(""),
  );
const numbers = (f) =>
  f
    ? `<p class="n">${esc(f.day)} 종가 $${f.close} · 5일 ${pct(f.d5)} · 21일 ${pct(f.d21)} · 63일 ${pct(f.d63)} (SPY 대비 ${f.d63VsSpy ?? "?"}%p) · 1년 고점 대비 ${pct(f.fromHigh)} · 시가총액 ${f.capUsdB == null ? "미확인" : `${(f.capUsdB * 10).toFixed(1)}억 달러`} · 다음 해 예상 EPS ${f.epsNextYear?.toFixed(2) ?? "미확인"} (90일 전 ${f.epsNextYear90dAgo?.toFixed(2) ?? "미확인"})</p>`
    : `<p class="n">가격 미확인</p>`;

const clue = (seen, ids) =>
  ids
    .map((id) => {
      const g = seen?.clues.groups.find((x) => x.id === id);
      if (g)
        return `${g.moved
          .slice(0, 4)
          .map((m) => m.symbol)
          .join("·")} 등 ${g.size}곳 동반 상승`;
      const s = seen?.clues.alone.find((x) => x.id === id);
      if (s) return `${s.symbol} 5일 ${pct(s.d5)}`;
      const e = seen?.clues.apart.find((x) => x.id === id);
      return e ? `${e.symbol} 이익 전망 +${e.epsUpPct}%, 주가 63일 ${pct(e.d63)}` : id;
    })
    .join(", ");

// What each lane added: found, found by it alone, studied, briefed, and how far the price had already gone.
export function gain(db, only) {
  const kinds = { g: "무리", s: "개별", e: "괴리" };
  return db
    .all(
      "SELECT round, body FROM briefs WHERE ? IS NULL OR round=? ORDER BY round",
      only ?? null,
      only ?? null,
    )
    .flatMap(({ round, body }) => {
      const b = JSON.parse(body);
      const rows = db
        .all("SELECT lane, symbol, body, facts FROM leads WHERE round=? ORDER BY id", round)
        .map((r) => ({ ...r, body: JSON.parse(r.body), facts: JSON.parse(r.facts) }))
        .filter((r) => r.body.role === "candidate");
      const earlier = new Set(
        db.all("SELECT DISTINCT symbol FROM leads WHERE round<?", round).map((r) => r.symbol),
      );
      const line = (name, mine, others) => {
        const list = [...new Set(mine.map((r) => r.symbol))];
        const past = list
          .map((s) => mine.find((r) => r.symbol === s).facts?.d63)
          .filter(Number.isFinite)
          .sort((x, y) => x - y);
        const has = (s) => list.includes(s);
        return {
          round: round.slice(0, 16),
          lane: name,
          found: list.length,
          alone: list.filter((s) => !others.some((r) => r.symbol === s)).length,
          fresh: list.filter((s) => !earlier.has(s)).length,
          d63median: past[past.length >> 1] ?? null,
          studied: b.dossiers
            .filter((d) => has(d.symbol))
            .map((d) => d.symbol)
            .join(" "),
          briefed: b.briefs
            .filter((x) => has(x.symbol))
            .map((x) => x.symbol)
            .join(" "),
          watching: (b.watching ?? [])
            .filter((x) => has(x.symbol))
            .map((x) => x.symbol)
            .join(" "),
          without: (b.base?.briefs ?? [])
            .filter((x) => has(x.symbol))
            .map((x) => x.symbol)
            .join(" "),
        };
      };
      const from = (lane) => rows.filter((r) => r.lane === lane);
      const rest = (lane) => rows.filter((r) => r.lane !== lane && r.lane !== "again");
      return [
        ...Object.keys(laneName)
          .filter((l) => from(l).length)
          .map((l) => line(laneName[l], from(l), rest(l))),
        ...Object.entries(kinds).flatMap(([k, name]) => {
          const mine = from("market").filter((r) => new RegExp(`(^|[^a-z])${k}\\d`).test(r.body.link));
          return mine.length ? [line(`└ ${name} 단서`, mine, rest("market"))] : [];
        }),
      ];
    });
}

export function render(db, round, laneGaps = []) {
  const b = JSON.parse(db.get("SELECT body FROM briefs WHERE round=?", round).body);
  const t = cite(b.evidence);
  const rows = db
    .all("SELECT * FROM leads WHERE round=? AND lane<>'again' ORDER BY id", round)
    .map((r) => ({ ...r, body: JSON.parse(r.body), facts: JSON.parse(r.facts) }));
  const from = (s) =>
    [
      ...new Set(
        rows.filter((r) => r.symbol === s && r.body.role === "candidate").map((r) => laneName[r.lane]),
      ),
    ].join(", ");
  const dossier = (s) => b.dossiers.find((d) => d.symbol === s);
  const stories = standing(db, round);
  const seen = JSON.parse(db.get("SELECT body FROM observations WHERE round=?", round)?.body ?? "null");
  const refs = (x) => (x.evidence ?? []).map((e) => (e.id ? t(`[${e.id}]`) : "")).join("");
  const found = JSON.parse(
    db.get("SELECT answer FROM calls WHERE round=? AND lane='explore' AND status='ok'", round)?.answer ??
      "null",
  );
  const u = usage(db, round);
  const total = u.reduce((n, x) => n + x.input + x.output, 0);
  const card = (x) => {
    const d = dossier(x.symbol);
    return `<article><h3>${esc(d.facts[x.symbol]?.name ?? "")} ${esc(x.symbol)} <small>${span[x.horizon]} · 발견 ${from(x.symbol)}</small></h3>${d.before ? `<p><b>다시 소개합니다(${d.before.times + 1}번째).</b> ${t(x.news || "새로 나온 이유가 적히지 않았습니다.")} <span class="n">지난 소개 ${kst(d.before.last)}</span></p>` : ""}<p class="t">${t(x.title)}</p>${numbers(d.facts[x.symbol])}
<dl><dt>무엇이 달라졌나</dt><dd>${t(x.change)}</dd><dt>왜 이 회사인가</dt><dd>${t(x.whyCompany)}</dd><dt>왜 지금인가</dt><dd>${t(x.whyNow)}</dd><dt>왜 아직 덜 반영됐나</dt><dd>${t(x.whyNotYet)}</dd>
<dt>가장 강한 반론</dt><dd class="c">${t(x.counter)}</dd>${x.risks?.length ? `<dt>함께 알아야 할 불리한 사실</dt><dd><ul>${x.risks.map((r) => `<li>${t(r)}</li>`).join("")}</ul></dd>` : ""}<dt>그래도 볼 이유</dt><dd>${t(x.reply)}</dd><dt>생각을 바꿀 조건</dt><dd>${t(x.invalid)}</dd><dt>다음 확인</dt><dd>${esc(x.nextDay)} ${t(x.nextCheck)}</dd></dl>
<details><summary>비교한 경쟁사와 근거</summary><ul>${d.report.rivals.map((r) => `<li><b>${esc(r.company)} ${esc(r.symbol)}</b> · ${{ us: "이 회사가 앞섬", them: "경쟁사가 앞섬", unclear: "불분명" }[r.ahead]} · ${esc(r.why)}</li>`).join("")}</ul><ul>${d.evidence.map((e) => `<li>${t(`[${e.id}]`)} ${e.against ? "(반론) " : ""}${esc(e.text)} <span class="n">${esc(e.day)}</span></li>`).join("")}</ul></details></article>`;
  };
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>G1.6 투자 브리핑</title><style>
:root{color-scheme:light dark;--m:light-dark(#5b6470,#a2acb8);--l:light-dark(#dfe3e8,#333a43);--a:light-dark(#0b5cad,#7db8f5)}body{font:16px/1.65 system-ui,sans-serif;max-width:820px;margin:auto;padding:24px 18px 64px;word-break:keep-all;overflow-wrap:anywhere}h1{font-size:1.5rem}h2{margin-top:2.4rem;font-size:1.15rem;border-top:1px solid var(--l);padding-top:1.2rem}h3{font-size:1.25rem;margin:0}h3 small,.n{color:var(--m);font-size:.85rem;font-weight:400}article{border:1px solid var(--l);border-radius:10px;padding:18px;margin:16px 0}.t{font-weight:650;font-size:1.08rem;margin:.3rem 0}dt{font-weight:650;margin-top:.8rem}dd{margin:0}.c{border-left:3px solid light-dark(#b5532a,#e8956c);padding-left:10px}a{color:var(--a)}dd small,li small{font-size:.72rem;border:1px solid var(--l);border-radius:4px;padding:0 4px;margin-left:3px}.ok{color:light-dark(#1c7340,#7fd3a0)}.rep{color:var(--a)}.inf{color:var(--m)}li{margin:.35rem 0}summary{cursor:pointer;margin-top:1rem;color:var(--a)}</style>
<h1>오늘의 투자 브리핑</h1><p class="n">G1.6 개발판 · 기준 ${kst(b.cut)} KST · 투자 결정은 직접 합니다. 위험 신호와 일정은 G1.3 화면에서 봅니다.</p>
<p>${t(b.view)}</p><p><b>관심이 옮겨갈 수 있는 곳.</b> ${t(b.shift)}</p>
<h2>더 알아볼 기업 ${b.briefs.length}건</h2>${b.briefs.map(card).join("") || `<p>${esc(b.empty)}</p>`}
${
  b.watching?.length
    ? `<h2>계속 보는 기업</h2><p class="n">전에 소개했고 그 뒤 새로운 이유는 없는 곳입니다.</p><ul>${b.watching.map((w) => `<li><b>${esc(w.symbol)}</b> ${t(w.note)} <span class="n">${dossier(w.symbol)?.before ? `소개 ${dossier(w.symbol).before.times}회 · 마지막 ${kst(dossier(w.symbol).before.last)}` : ""}</span></li>`).join("")}</ul>`
    : ""
}
<p class="n">표시: <b>원문 일치</b>는 인용 문구가 주소의 본문에 있음, <b>미대조</b>는 출처 주소가 있으나 자동으로 열거나 대조하지 못함, <b>추론</b>과 표시 없는 문장은 해석입니다.</p>
<h2>조사했지만 고르지 않은 기업</h2><ul>${b.held.map((h) => `<li><b>${esc(h.symbol)}</b> ${t(h.why)}</li>`).join("") || "<li>없음</li>"}</ul>
<h2>이야기 지도</h2>${stories.map((s) => `<details><summary>${esc(s.title)} · ${stage[s.stage]}${{ new: " · 새 이야기", revised: " · 오늘 수정", dormant: " · 휴면" }[s.today] ?? ""}</summary><p>${esc(s.belief)}</p><p><b>달라진 점</b> ${esc(s.change)}</p><ul>${s.bottlenecks.map((x) => `<li><b>다음 병목 · ${esc(x.what)}</b> ${esc(x.why)} <span class="n">${esc(x.when)} · ${esc(x.crowded)}</span></li>`).join("")}</ul><p><b>생각을 바꿀 조건</b> ${esc(s.disconfirm)}</p></details>`).join("")}
${
  b.context?.moves
    ? `<h2>시장에서 먼저 움직인 것</h2><p class="n">${esc(seen?.day)} 마감 기준. 매수 신호가 아니라 조사의 출발점입니다.</p><ul>${b.context.moves.map((m) => `<li><b>${why[m.kind]}</b> ${esc(m.what)}${refs(m)} <span class="n">${m.next ? `다음: ${esc(m.next)} · ` : ""}단서 ${esc(clue(seen, m.clues))}</span></li>`).join("") || "<li>조사할 만한 움직임이 없었습니다.</li>"}</ul>`
    : ""
}${
  seen?.awake.length
    ? `<h2>예전 후보 중 움직이기 시작한 곳</h2><ul>${seen.awake.map((x) => `<li><b>${esc(x.symbol)}</b> ${esc(x.since)}에 $${x.start}로 등록 · 최근 5일 ${pct(x.d5)} · 거래대금 ${x.trade ?? "?"}배 <span class="n">당시 이유: ${esc(x.shift)}</span></li>`).join("")}</ul>`
    : ""
}
<h2>백지 탐색이 찾은 변화</h2><ul>${(b.context?.changes ?? found?.changes ?? []).map((c) => `<li>${esc(c.what)}${b.context ? refs(c) : ""} <span class="n">다음: ${esc(c.next)}</span></li>`).join("") || "<li>탐색 실패</li>"}</ul>
<h2>전체 후보 ${new Set(rows.filter((r) => r.body.role === "candidate").map((r) => r.symbol)).size}곳</h2><details><summary>목록과 고르지 않은 이유</summary><ul>${[...new Set(rows.filter((r) => r.body.role === "candidate").map((r) => r.symbol))].map((s) => `<li><b>${esc(s)}</b> <span class="n">${from(s)} · 63일 ${pct(rows.find((r) => r.symbol === s).facts?.d63)}</span> ${esc(b.chosen.others.find((o) => o.symbol === s)?.why ?? (dossier(s) ? "심층 조사함" : ""))}</li>`).join("")}</ul></details>
<h2>실행 기록</h2><p class="n">호출 ${u.length}회 · ${total.toLocaleString()}토큰(캐시 입력 ${u.reduce((n, x) => n + x.cached, 0).toLocaleString()} 포함) · 검색어 ${u.reduce((n, x) => n + x.queries, 0)}개 · 빠진 것: ${esc([...laneGaps, ...b.gaps].join(", ") || "없음")}</p></html>`;
}
export function write(db, round, gaps) {
  const url = new URL(`brief-${round.replace(/[:.]/g, "-")}.html`, home);
  mkdirSync(home, { recursive: true, mode: 0o700 });
  writeFileSync(url, render(db, round, gaps), { mode: 0o600 });
  return fileURLToPath(url);
}
