window.forecastUI = (D, tabs, { el, esc, table, section, pct }) => {
  const { calls, version, evaluations, ledger } = D.v2;
  const prose = (s) => esc(s.replace(/^\d{1,2}\/\d{1,2} 뉴욕 종가부터\s*/, "").replace(/\s*\[e\d+\]/g, ""));
  const latest = calls.find((c) => c.ai);
  const names = new Map(D.forecast.rows.map((x) => [x.id, x.name]));
  const name = (id) => esc(names.get(id) ?? id);
  const trio = (ids) => ids.map((id) => `<span>${name(id)} <b>${esc(id)}</b></span>`).join(" ");
  const labels = {
    forecast: "주간 전망",
    monitor: "정량 분석",
    rotation: "주도권 전환",
    supply: "공급망",
    macro: "거시경제",
    brief: "브리핑",
    deep: "기업 심층 분석",
  };
  const day = (s) => new Date(s).toLocaleDateString("sv-SE", { timeZone: "America/New_York" });
  const rows = D.forecast.rows;
  const show = (fn) => () => {
    el("screen").innerHTML = section(fn());
  };
  function render(h) {
    const ai = latest?.ai.find((x) => x.h === h);
    const q = D.forecast.quant.find((x) => x.h === h);
    const theme = ai?.theme ?? q.theme[0];
    const base = latest?.baseline ?? D.forecast.baseline;
    const lead = ai?.sector ?? q.sector;
    const entrant = lead.filter((x) => !base.includes(x));
    const reason =
      ai?.reason ?? "기간별로 주도력·부상·가격 매력도 순위의 가중치를 다르게 적용한 정량 후보입니다.";
    const first = ai?.thesis ?? `${lead.map((x) => names.get(x)).join(" · ")} 상대강도 상위 후보`;
    const dataDate = latest?.date ?? D.date;
    const label = ai
      ? `AI 전망 · ${labels[latest.route.name]} · ${day(latest.issued)} 발행`
      : "정량 전망 · AI 전망 대기";
    el("future").innerHTML = `<section class="future">
 <div class="row"><small>RADAR v${esc(version)}　/　${label}</small><div class="switch">${[5, 20, 60].map((x) => `<button data-h="${x}" aria-pressed="${h === x}">${x}거래일</button>`).join("")}</div></div>
 <h2>${prose(first)}</h2>
 <p>${prose(reason)}</p>
 <div class="targets"><div><small>예상 상위 섹터 3개</small><div>${trio(lead)}</div></div><div><small>${ai ? "AI 관찰 테마 · 기업" : "정량 관찰 테마"}</small><div>${name(theme)} <b>${esc(theme)}</b> ${ai ? " · " + esc(ai.stock) : ""}</div></div></div>
 <div class="callout"><b>단순 모멘텀과 비교</b> ${entrant.length ? entrant.map(name).join(" · ") + " 신규 진입 예상" : "기존 상위 3개 유지 예상"} <small>기준 순위 ${base.join(" · ")}</small></div>
 ${ai ? `<div class="callout"><b>확인할 촉매</b> ${prose(ai.catalyst)}</div><div class="callout"><b>무효화 조건</b> ${prose(ai.invalidation)}</div>` : ""}
 <small>시세 ${dataDate} 기준 · 발행 다음 미국 거래일 종가부터 ${h}거래일간 검증 · ${ai ? "미확정 투자 가설" : "상대순위 모형"}${dataDate !== D.date ? " · 최신 시세와 전망 기준일이 다릅니다" : ""}</small></section>`;
    for (const b of el("future").querySelectorAll("button")) b.onclick = () => render(Number(b.dataset.h));
  }
  render(20);
  tabs["전망 기록"] = show(
    () =>
      "<h2>가설 변경 이력</h2><p>같은 기간의 직전 AI 전망과 비교합니다. 강화·약화는 예상 순위 이동, 철회는 후보 제외를 뜻합니다. 기존 평가는 계속됩니다.</p>" +
      (calls
        .filter((c) => c.ai)
        .map(
          (
            c,
            i,
          ) => `<details ${i ? "" : "open"}><summary>${day(c.issued)} 발행 · 시세 ${c.date} · ${esc(c.model)} · ${esc(c.agents.join(" / "))}</summary>
 ${c.ai
   .map(
     (
       a,
     ) => `<h3>${a.h}거래일 · ${prose(a.thesis)}</h3><p>${prose(a.reason)}</p><p>촉매　${prose(a.catalyst)}<br>무효화　${prose(a.invalidation)}</p>
 ${table(
   ["대상", "분류", "직전", "이번", "변화"],
   c.changes
     .filter((x) => x.h === a.h)
     .map((x) => [
       name(x.id),
       { sector: "섹터", theme: "테마", stock: "종목" }[x.type],
       x.prior || "—",
       x.rank || "—",
       x.state,
     ]),
 )}`,
   )
   .join("")}
 <small>입력 ${c.dataHash.slice(0, 12)} · 설정 ${c.configHash.slice(0, 12)}</small>
 ${c.sources?.length ? `<details><summary>참고 자료</summary><pre>${esc(c.sources.join("\n"))}</pre></details>` : ""}</details>`,
        )
        .join("") || "발행된 AI 전망이 없습니다."),
  );
  tabs["세 가지 점수"] = show(
    () => `<h2>현재 주도력과 다음 후보</h2><p>그룹 내 0~100 상대 점수입니다. 부상은 상대강도 가속과 단기 반전, 가격 매력도는 과도한 이격을 피하면서 추세와 상승 확산을 봅니다. 기업가치 평가나 확률을 의미하지 않습니다.</p>
 ${table(
   ["기간", "정량 섹터", "정량 테마"],
   D.forecast.quant.map((q) => [q.h + "일", q.sector.join(" · "), q.theme.join(" · ")]),
 )}
 ${["sector", "theme"]
   .map(
     (g) =>
       `<h3>${g === "sector" ? "섹터" : "테마"} · 부상 순</h3>` +
       table(
         ["분야", "주도력", "부상", "가격 매력도", "5일", "20일", "60일"],
         rows
           .filter((r) => r.group === g)
           .sort((a, b) => b.emergence - a.emergence)
           .map((r) => [
             name(r.id) + " " + esc(r.id),
             ...["leadership", "emergence", "opportunity", 5, 20, 60].map((k) => r[k].toFixed(1)),
           ]),
       ),
   )
   .join("")}`,
  );
  tabs["전략 비교"] = show(
    () =>
      `<h2>동일 시점 성과 비교</h2><p>모든 전략은 각 발행일 다음 거래일 종가를 기준으로 합니다. SPY 대비 동일 비중 초과 수익률(%p)과 실제 상위 섹터 적중 수를 표시합니다. 비용과 세금은 제외합니다.</p>${table(
        [
          "발행일",
          "기간",
          "시작",
          "종료",
          "상태",
          "AI",
          "정량",
          "모멘텀",
          "가격 매력도",
          "AI 테마",
          "AI 종목",
        ],
        evaluations.map((g) => [
          day(g.issued),
          g.h + "일",
          g.from ?? "—",
          g.to ?? "—",
          g.status,
          ...["sector", "quant", "baseline", "opportunity", "theme", "stocks"].map((k) => {
            const s = g.scores?.[k];
            return pct(s?.excess, "") + (s?.hits != null && k !== "theme" ? " · " + s.hits + "/3" : "");
          }),
        ]),
      )}` +
      calls
        .map(
          (c) =>
            `<details><summary>${c.date} 시세 · ${esc(c.route.reason)} · ${c.ai ? "AI + 정량" : "정량"}</summary>${table(
              ["기간", "AI", "정량", "모멘텀", "가격 매력도"],
              c.quant.map((q) => [
                q.h + "일",
                c.ai?.find((x) => x.h === q.h)?.sector.join(" ") ?? "—",
                q.sector.join(" "),
                c.baseline.join(" "),
                c.opportunity.join(" "),
              ]),
            )}</details>`,
        )
        .join(""),
  );
  if (ledger)
    tabs["실행 현황"] = show(
      () => `${D.id === "rotation" ? '<a href="operations.html">시스템 운영 모니터링 열기 ↗</a>' : ""}<h2>v2 토큰 예산</h2><p>생성 시점의 로컬 집계입니다. 실패·미완료 작업은 예약량을 반영합니다. ChatGPT 구독 잔량과 다릅니다.</p>${table(
        ["기간", "사용 및 예약", "한도", "잔여"],
        ["day", "week", "month"].map((k, i) => [
          ["오늘", "이번 주", "이번 달"][i],
          ...[ledger.spent[k], ledger.limits[k], Math.max(0, ledger.limits[k] - ledger.spent[k])].map((x) =>
            x.toLocaleString("ko"),
          ),
        ]),
      )}
 <h3>실행 판단</h3>${table(
   ["시세", "경로", "선택 근거", "결과"],
   calls
     .slice(0, 12)
     .map((c) => [
       c.date,
       labels[c.route.name],
       esc(c.route.reason),
       esc(c.failure ?? (c.ai ? "전망 발행" : "정량 기록")),
     ]),
 )}
 <h3>모델 호출</h3>${table(
   ["날짜", "목적", "전문가", "상태", "토큰", "시간"],
   ledger.jobs.map((j) => [
     j.day,
     labels[j.route],
     esc(j.agents?.join(" · ") || "메인"),
     esc(j.status),
     j.tokens.toLocaleString("ko"),
     j.ms ? Math.round(j.ms / 1000) + "초" : "—",
   ]),
 )}`,
    );
};
