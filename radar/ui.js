function showRadar(D) {
  const el = (id) => document.getElementById(id),
    esc = (s) =>
      String(s ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
  const pct = (n, u = "%") =>
    n == null ? "—" : `<span class="${n >= 0 ? "pos" : "neg"}">${n > 0 ? "+" : ""}${n.toFixed(1)}${u}</span>`;
  const card = (a, b, c) =>
    `<article><small>${a}</small><strong>${esc(b)}</strong><small>${esc(c)}</small></article>`;
  const section = (s) => `<section>${s}</section>`;
  const sectors = D.rotation?.rows.filter((x) => x.group === "sector") ?? [],
    ai = D.ai[0];
  const current = [...sectors]
    .sort((a, b) => b.rs - a.rs)
    .slice(0, 3)
    .map((x) => x.id);
  el("stamp").textContent = `US  /  ${D.id}  ·  시세 ${D.date}`;
  if (D.changes) {
    const c = D.changes,
      note = D.brief,
      ai = note?.status === "ok";
    const move = c.above < c.wasAbove ? "축소" : c.above > c.wasAbove ? "확대" : "유지";
    const fallback = {
      quiet: "감지 기준을 넘는 변화 없음",
      repeat: "최근과 같은 전환 신호",
      unavailable: "AI 응답 미확인",
      pending: "AI 분석 대기",
      off: "AI 요약 꺼짐",
      revised: "시세 수정으로 이전 해석 제외",
    };
    const rising = c.events.find((x) => x.phase === "주도" && x.prevPhase !== "주도");
    const lead = c.total
      ? `SPY를 앞선 섹터 ${c.wasAbove}개 → ${c.above}개${rising ? ` · ${esc(rising.name)} 주도 진입` : ` · 강세 범위 ${move}`}`
      : "비교할 섹터 시세가 부족합니다";
    const sentence = (s) =>
      esc(s)
        .replace(/(했다|았다|었다|이다|된다|한다) (?=[가-힣])/g, "$1. ")
        .replace(/([^.!?])$/, "$1.");
    const evidence = c.evidence
      .map(
        (
          x,
        ) => `<div><b>${esc(x.name)} <small>${esc(x.id)}</small></b><span>${x.prevPhase === x.phase ? `${x.phase} 유지` : `${x.prevPhase} → ${x.phase}`}</span>
 <div>${pct(x.prev, "%p")} → ${pct(x.rs, "%p")}</div></div>`,
      )
      .join("");
    el("brief").innerHTML = `<section class="brief">
 <div class="row"><b>${ai ? "AI 시장 브리핑" : "정량 시장 브리핑"} &nbsp; <small>${ai ? esc(note.model) : (fallback[note?.status] ?? "")}</small></b><small>${c.from} → ${c.date} · 5거래일 변화</small></div>
 <h2>${lead}</h2>
 ${ai ? `<p>${sentence(note.why)}</p>` : ""}
 <div class="facts">${evidence}</div>
 ${ai ? `<p class="watch"><b>확인할 신호</b> ${sentence(note.watch)}</p>` : ""}
 <div class="row"><small>최근 20거래일 수익률 − SPY 수익률 · 비교 섹터 ${c.total}개</small></div>
 <details><summary>주요 변화 ${c.events.length}건과 판정 기준</summary>
 ${ai ? `<p>AI 판단 · ${sentence(note.headline)}</p>` : ""}
 <p>시장 대비 우위가 뒤집히거나 주도 구간에 진입·이탈한 분야 중 초과 수익률 변화가 섹터 ${c.thresholds.sector}%p, 테마 ${c.thresholds.theme}%p 이상인 경우입니다. 가격 변화만으로 원인을 확인할 수는 없습니다.</p>
 ${table(
   ["분야", "구분", "상태 변화", c.from, c.date, "차이"],
   c.events.map((x) => [
     esc(x.name),
     x.group === "sector" ? "섹터" : "테마",
     `${x.prevPhase} → ${x.phase}`,
     pct(x.prev, "%p"),
     pct(x.rs, "%p"),
     pct(x.delta, "%p"),
   ]),
 )}</details></section>`;
  }
  el("cards").innerHTML =
    !D.v2 && D.ideas
      ? card("현재 주도 · 20일 상대강도", current.join("  "), "SPY 대비 수익률 순위") +
        card(
          "이번 주 정량 후보",
          (D.weekly?.sector ?? D.ideas.sector).join("  "),
          D.weekly?.period ?? "미발행 미리보기",
        ) +
        card(
          "AI 예상 상위 3개",
          ai?.complete ? ai.sector.join("  ") : "검증 대기",
          ai?.period ?? "아직 유효한 결과 없음",
        ) +
        card(
          "종목 후보군",
          `${D.ideas.coverage}개 중 ${D.ideas.stocks.length}개`,
          "사용자 정의 표본 기준 선별",
        )
      : "";
  function spark(path) {
    const p = path.filter((x) => x != null),
      lo = Math.min(...p),
      hi = Math.max(...p);
    const d = path
      .map((x, i) =>
        x == null
          ? ""
          : `${(!i || path[i - 1] == null ? "M" : "L") + ((i * 107) / path.length).toFixed(1)} ${(25 - (23 * (x - lo)) / (hi - lo || 1)).toFixed(1)}`,
      )
      .join(" ");
    return `<svg width="108" height="28"><path stroke="${p.at(-1) > p[0] ? "#108375" : "#b45a43"}" fill="none" stroke-width="1.3" d="${d}"/></svg>`;
  }
  function table(head, rows) {
    return `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((x) => `<td>${x}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  }
  function list(group) {
    const stock = group === "stocks",
      rows = stock ? D.ideas.stocks : D.rotation.rows.filter((x) => x.group === group);
    el("screen").innerHTML = section(
      '<div class="row"><b>상대 순위 · 열 제목을 눌러 정렬</b><input id="q" placeholder="이름 또는 티커 검색"></div><p>수익률은 수정종가 기준. RS는 20거래일 SPY 대비 초과 수익률, 가속은 직전 20일 대비 RS 변화(%p).</p><div id="data"></div>',
    );
    const cols = [
      [
        "id",
        stock ? "후보 · 연관 ETF" : "티커 · 분야",
        (r) => `<b>${esc(r.id)}</b> ${esc(r.name ?? r.links.join(" · "))}`,
      ],
      ["score", "점수", (r) => `<b>${r.score.toFixed(1)}</b>`],
      ["phase", "흐름", (r) => `<span class="tag">${r.phase}</span>`],
      ...[5, 20, 63, 126].map((n) => [`r${n}`, `${n}일`, (r) => pct(r[`r${n}`])]),
      ["rs", "RS", (r) => pct(r.rs, "")],
      ["acc", "가속", (r) => pct(r.acc, "")],
    ];
    if (!stock)
      cols.push(
        ["breadth", "시장 상회", (r) => (r.count ? `${Math.round(r.breadth)}% / ${r.count}개` : "—")],
        ["delta", "5일 점수 Δ", (r) => pct(r.delta, "")],
        ["id", "1년 상대 추이", (r) => spark(r.path)],
      );
    let key = "score",
      dir = -1;
    function paint() {
      const show = rows
        .filter((r) => [r.id, r.name, r.links].join(" ").toUpperCase().includes(el("q").value.toUpperCase()))
        .sort((a, b) => dir * (typeof a[key] === "string" ? a[key].localeCompare(b[key]) : a[key] - b[key]));
      el("data").innerHTML = table(
        cols.map((c) => c[1]),
        show.map((r) => cols.map((c) => c[2](r))),
      );
      document.querySelectorAll("th").forEach((t, i) => {
        t.onclick = () => {
          dir = key === cols[i][0] ? -dir : -1;
          key = cols[i][0];
          paint();
        };
      });
    }
    el("q").oninput = paint;
    paint();
  }
  function reports() {
    el("screen").innerHTML = section(
      (D.attempt && D.attempt.period !== ai?.period
        ? "<p>최근 실행이 아직 완료되지 않았습니다. 로그를 확인하세요.</p>"
        : "") +
        (D.ai
          .map((a, i) =>
            !a.usage
              ? `<details ${!i ? "open" : ""}><summary>${esc(a.period)} · ${esc(a.model)}</summary><pre>${esc(a.text)}</pre></details>`
              : `<details ${!i ? "open" : ""}><summary>${esc(`${a.period} · ${a.model} · ${a.complete ? "완료" : "불완전"} · ${Math.round(a.ms / 1000)}초`)}</summary><p>${esc(
                  Object.values(a.runs)
                    .map((x) => x.name + (x.done ? " ✓" : " ?"))
                    .join(" / "),
                )} · 입력 ${a.usage.inputTokens} · 출력 ${a.usage.outputTokens}</p><p>검증 기준은 아래 AI 원문보다 우선합니다. 뉴욕 발행일 다음 거래일 종가부터 5·20·60거래일 후까지 비교합니다.</p><pre>${esc(a.text)}</pre></details>`,
          )
          .join("") || "저장된 보고서가 없습니다."),
    );
  }
  function scores() {
    el("screen").innerHTML = section(
      `<b>발표 다음 거래일 종가부터 측정 · SPY 대비 %p</b><p>수익률은 동일 비중 단순 평균입니다. 적중은 실제 상위 3개에 포함된 섹터 수입니다. 단순 전략은 발표 당시 20일 수익률 상위 3개입니다.</p>${table(
        ["발표일 · 방식", "섹터 후보", "기간", "평가일", "적중", "섹터", "단순 전략", "테마", "종목"],
        D.grades.map((g) => [
          `${new Date(g.issued).toLocaleDateString("sv-SE", { timeZone: "America/New_York" })} · ${g.layer}`,
          g.ids.join(" "),
          `${g.h}일`,
          g.pending ? "시세 대기" : (g.to ?? "대기"),
          g.scores?.sector?.hits == null ? "—" : `${g.scores.sector.hits}/3`,
          ...["sector", "baseline", "theme", "stocks"].map((k) => pct(g.scores?.[k]?.excess, "")),
        ]),
      )}`,
    );
  }
  const tabs = {};
  if (D.flow) tabs["시장 흐름"] = () => showFlow(D, el("screen"), esc);
  if (D.shadow) tabs["모델 검증"] = () => window.shadowPanel(D.shadow, { el, table, esc, section });
  if (D.v2) {
    el("cards").hidden = true;
    el("cards").style.display = "none";
    window.forecastUI(D, tabs, { el, esc, table, section, pct });
  }

  if (D.flow) {
    tabs["로테이션 지도"] = () => window.marketMaps(D, el("screen"), esc, "rotation");
    tabs["산업 연결망"] = () => window.marketMaps(D, el("screen"), esc, "network");
  }
  if (D.rotation) Object.assign(tabs, { 섹터: () => list("sector"), 테마: () => list("theme") });
  if (D.ideas)
    Object.assign(tabs, { 종목: () => list("stocks"), "심층 리서치": reports, "기존 예측 검증": scores });
  if (D.allocation)
    tabs["모의 배분"] = () =>
      (el("screen").innerHTML = section(
        `목표 비중 예시 · 주문 없음${table(
          ["종목", "비중"],
          Object.entries({ ...D.allocation.weights, CASH: D.allocation.cash }).map(([s, v]) => [
            esc(s),
            `${(v * 100).toFixed(1)}%`,
          ]),
        )}`,
      ));
  for (const [key, value] of Object.entries(D.extras ?? {}))
    tabs[key] = () => (el("screen").innerHTML = section(`<pre>${esc(JSON.stringify(value, null, 2))}</pre>`));
  if (!Object.keys(tabs).length)
    tabs.결과 = () => (el("screen").innerHTML = section(`<pre>${esc(JSON.stringify(D, null, 2))}</pre>`));
  const routes = {
    "모델 검증": "validation",
    "전망 기록": "forecasts",
    "세 가지 점수": "scores",
    "전략 비교": "compare",
    "실행 현황": "usage",
    "로테이션 지도": "rotation",
    "산업 연결망": "network",
  };
  for (const [name, fn] of Object.entries(tabs)) {
    const b = document.createElement("button");
    b.textContent = name;
    b.dataset.route = routes[name] ?? "";
    b.onclick = () => {
      document.querySelectorAll("nav button").forEach((x) => {
        x.className = "";
      });
      b.className = "active";
      if (location.protocol.startsWith("http"))
        history.replaceState(
          null,
          "",
          location.pathname + location.search + (routes[name] ? `#${routes[name]}` : ""),
        );
      fn();
    };
    el("tabs").append(b);
  }
  const openTab = () =>
    (
      Array.from(el("tabs").children).find((b) => b.dataset.route === location.hash.slice(1)) ??
      el("tabs").firstChild
    ).click();
  window.addEventListener("hashchange", openTab);
  openTab();
  el("footer").textContent =
    `Yahoo Finance · 마지막 일봉은 잠정치일 수 있음 · 후보 표본은 ETF 전체 보유 종목과 다름 · 점수는 상승 확률이 아님 · 기준일 누락 ${D.missing.join(", ") || "없음"} · 생성 ${new Date(D.created).toLocaleString("ko")}`;
}
showRadar(window.radarData);

function showFlow(D, host, esc) {
  const { dates, values } = D.flow;
  const signed = (v) => (v == null ? "—" : (v > 0 ? "+" : "") + v.toFixed(1));
  const date = (i) => dates[i].slice(5).replace("-", "/");
  const rows = D.rotation.rows;
  host.innerHTML = `<section id="flow">
 <div class="row"><div><h2>분야별 주도 흐름</h2><small>SPY 대비 수익률 차이 (%p) · 왼쪽부터 5거래일 간격 · ${date(0)} → ${date(9)}</small></div>
 <div class="controls">
 <select aria-label="수익률 측정 기간" id="horizon"><option value="5">단기 · 5일</option><option selected value="20">중기 · 20일</option><option value="63">장기 · 63일</option></select>
 <select aria-label="정렬 기준" id="ordering"><option value="level">상대강도 순</option><option value="gain">강세 전환 순</option><option value="loss">약세 전환 순</option></select>
 </div></div>
 <div class="row legend"><span>시장 하회 <i></i> 시장 상회</span><small>색이 진할수록 격차가 큽니다. ±10%p에서 최대 농도 · Δ는 20거래일 전 대비 변화</small></div>
 <div id="readout" aria-live="polite"></div><div id="panels"></div>
 <small>각 칸을 누르면 해당 시점의 수치와 순위가 표시됩니다. 섹터와 테마는 각각 비교하며, 같은 종목이 여러 ETF에 포함될 수 있습니다. ${D.rotation.missing.length ? `데이터 부족으로 제외한 ETF ${esc(D.rotation.missing.join(", "))}` : ""}</small>
 </section>`;
  const find = (id) => host.querySelector(`#${id}`);
  function paint() {
    const n = find("horizon").value,
      order = find("ordering").value;
    const all = rows
      .map((r) => {
        const series = values[r.id][n],
          v = series[9],
          delta = v == null || series[5] == null ? null : v - series[5];
        return {
          ...r,
          series,
          v,
          delta,
          sort: order === "level" ? v : delta == null ? null : order === "gain" ? delta : -delta,
        };
      })
      .sort((a, b) => (b.sort ?? -Infinity) - (a.sort ?? -Infinity) || a.id.localeCompare(b.id));
    const sectors = all.filter((x) => x.group === "sector"),
      themes = all.filter((x) => x.group === "theme");
    const color = (x) => {
      if (x == null) return "#edf0f3";
      const base = [243, 245, 246],
        to = x >= 0 ? [0, 112, 102] : [181, 65, 33];
      const alpha = Math.sqrt(Math.min(1, Math.abs(x) / 10));
      return `rgb(${base.map((v, i) => Math.round(v + alpha * (to[i] - v))).join(",")})`;
    };
    function panel(title, list) {
      return `<div><div class="strip axis"><b>${title}</b>${dates.map((_, i) => `<span>${[0, 3, 6, 9].includes(i) ? date(i) : ""}</span>`).join("")}<span>최근</span><span>Δ</span></div>${list
        .map(
          (r) =>
            `<div class="strip line" data-id="${esc(r.id)}"><span title="${esc(r.name)}"><b>${esc(r.id)}</b>${esc(r.name)}</span>${r.series.map((x, i) => `<button data-time="${i}" aria-label="${esc(r.name)} ${dates[i]} ${signed(x)}%p" style="background:${color(x)}">${x == null ? "×" : ""}</button>`).join("")}<strong>${signed(r.v)}</strong><span class="${r.delta > 0 ? "pos" : "neg"}">${signed(r.delta)}</span></div>`,
        )
        .join("")}</div>`;
    }
    const cut = Math.max(0, Math.ceil((themes.length - sectors.length) / 2));
    find("panels").innerHTML =
      `<div>${panel(`섹터 · ${sectors.length}`, sectors)}${panel(`테마 · 1–${cut}`, themes.slice(0, cut))}</div>${panel(`테마 · ${cut + 1}–${themes.length}`, themes.slice(cut))}`;
    function inspect(button) {
      const id = button.closest(".line").dataset.id,
        i = Number(button.dataset.time);
      const r = all.find((x) => x.id === id),
        v = r.series[i],
        group = r.group === "sector" ? sectors : themes;
      const known = group.map((x) => x.series[i]).filter((x) => x != null);
      const rank = known.filter((x) => x > v).length + 1;
      find("readout").textContent =
        `${dates[i]}   ·   ${r.name} (${id})   ·   ${n}일 SPY 대비 ${v == null ? "자료 없음" : `${signed(v)}%p   ·   ${r.group === "sector" ? "섹터" : "테마"} ${known.length}개 중 ${rank}위`}`;
      host.querySelector(".point")?.classList.remove("point");
      button.classList.add("point");
    }
    for (const b of host.querySelectorAll(".line button")) {
      b.onfocus = b.onclick = b.onpointerenter = () => inspect(b);
    }
    inspect(host.querySelector('.line button[data-time="9"]'));
  }
  find("horizon").onchange = find("ordering").onchange = paint;
  paint();
}
