window.shadowPanel = (data, { el, table, esc, section }) => {
  const { report, call, forward } = data;
  const labels = {
    A: "20일 모멘텀",
    B: "기존 v2",
    C: "v2 + 거시",
    D: "v2 + 심리",
    E: "v2 + 둘 다",
    P: "기간별 가격",
    F: "신규 통합",
  };
  const fmt = (v, n = 3) => (Number.isFinite(v) ? v.toFixed(n) : "—");
  const pct = (v) => (v == null ? "—" : fmt(v * 100, 1) + "%");
  const stats = (list) =>
    list
      .filter((s) => s.n)
      .map(
        (s) =>
          "<h3>" +
          s.h +
          "거래일 · " +
          s.n +
          "건 · 비중첩 " +
          s.blocks +
          "건</h3>" +
          table(
            ["전략", "초과 %p", "비용 후 %p", "평균 적중 / 3", "신규 정밀도", "신규 포착률", "비중첩 %p"],
            Object.entries(labels).map(([key, label]) => {
              const a = s[key];
              return [
                label,
                fmt(a.excess),
                fmt(a.net),
                fmt(a.hits, 2),
                pct(a.precision),
                pct(a.recall),
                fmt(a.independent),
              ];
            }),
          ) +
          "<p>11개 섹터 동일 비중 초과수익 " +
          fmt(s.equal) +
          "%p · 미달 항목 " +
          Object.entries(s.tests)
            .filter(([, ok]) => !ok)
            .map(
              ([key]) =>
                ({
                  sample: "표본 수",
                  discovery: "신규 발굴",
                  excess: "초과수익",
                  hits: "적중 수",
                  independent: "비중첩 수익",
                  confidence: "신뢰구간",
                })[key],
            )
            .join(" · ") +
          "</p>" +
          "<p>통합 모델의 초과수익 차이 95% 구간 하한 · 모멘텀 대비 " +
          fmt(s.bounds.A) +
          "%p · v2 대비 " +
          fmt(s.bounds.B) +
          "%p</p>",
      )
      .join("") || "<p>아직 확정된 관측이 없습니다.</p>";
  const brief = report
    ? "<h2>모델 검증 · " +
      (report.promote ? "과거 기준 충족" : "기본 모델 v2 유지") +
      "</h2><p>비교 모델은 실제 추천에 반영하지 않습니다. 11개 섹터에서 3개를 골라 다음 거래일 종가에 동일 비중으로 진입한 모의 결과입니다. AI 전망과 실제 거래 수익은 포함하지 않습니다.</p>" +
      table(
        ["분리 평가", "모멘텀", "기존 v2", "신규 통합", "승격 기준"],
        report.test.stats.map((s) => [
          s.h + "거래일",
          fmt(s.A?.excess),
          fmt(s.B?.excess),
          fmt(s.F?.excess),
          s.pass ? "충족" : "미달",
        ]),
      ) +
      "<p>SPY 대비 기간 평균 %p · 비용 전 · 보유 기간이 겹칩니다. 동일한 거래일을 공유하는 표본은 독립 관측이 아닙니다. 현재 구성 종목과 수정 가격을 사용해 과거 결과에 편향이 있을 수 있습니다.</p>"
    : "<h2>병렬 모델 기록</h2>";
  const tests = report
    ? ["test", "dev", "recent"]
        .map((key, k) => {
          const t = report[key];
          return (
            "<details " +
            (k ? "" : "open") +
            "><summary>" +
            ["분리 평가", "개발", "기존 검토"][k] +
            " · " +
            t.start +
            " ~ " +
            t.end +
            "</summary><p>5일·20일 후보가 일치한 날 · 기존 " +
            t.overlap.B[0] +
            "일 → 통합 " +
            t.overlap.F[0] +
            "일 / " +
            t.days +
            "일</p>" +
            stats(t.stats) +
            (t.regimes
              ? "<details><summary>관측 시점 위험 국면별 평균 초과수익 (%p)</summary>" +
                table(
                  ["기간", "국면", "표본", "모멘텀", "v2", "v2 + 심리", "신규 통합"],
                  t.regimes.map((r) => [
                    r.h + "일",
                    esc(r.state),
                    r.n,
                    ...["A", "B", "D", "F"].map((k) => fmt(r[k])),
                  ]),
                ) +
                "</details>"
              : "") +
            "</details>"
          );
        })
        .join("")
    : "";
  const local = call
    ? "<h2>로컬 관측 · " +
      esc(call.date) +
      "</h2><p>" +
      esc(call.state.risk) +
      " · " +
      esc(call.state.rates) +
      " · " +
      (call.state.conflict ? "변동성과 시장폭 신호가 엇갈림" : "변동성과 시장폭 방향 일치") +
      " · " +
      esc(call.change ?? "국면 전환 기록 없음") +
      "</p>" +
      table(
        ["기간", "v2", "v2 + 심리", "신규 통합"],
        call.sets.map((s) => [s.h + "일", ...["B", "D", "F"].map((k) => esc(s[k].join(" ")))]),
      ) +
      "<h3>월간 지표 · 관측 전용</h3><p>실제 수집 시각 " +
      esc(call.asOf) +
      " · 최초 발표 시각 미확인 · 소급 예측과 순위에서 제외합니다.</p>" +
      table(
        ["지표", "기준월", "전년 동월 대비"],
        ["CPIAUCSL", "PCEPI", "UNRATE", "IPMAN"].map((id, i) => {
          const a = call.monthlyData[id];
          return [
            ["소비자물가", "PCE 물가", "실업률", "제조업 생산"][i],
            a?.day ?? "미확인",
            a ? fmt(a.yoy, 2) + (i === 2 ? "%p" : "%") : "—",
          ];
        }),
      ) +
      "<details><summary>후보 선정 경로 · " +
      call.pool.length +
      "개</summary>" +
      table(
        ["종목", "선정 근거"],
        call.pool.map((x) => [esc(x.id), esc(x.why.join(" · "))]),
      ) +
      "</details><details><summary>산업별 표본과 민감도</summary>" +
      table(
        ["섹터", "표본", "거시", "심리"],
        call.coverage.map((c, i) => [
          esc(c.id),
          c.n + "/" + c.total,
          fmt(call.rows[i].macro),
          fmt(call.rows[i].sentiment),
        ]),
      ) +
      "</details>"
    : "";
  el("screen").innerHTML = section(
    brief +
      "<p>신규 후보는 당일 모멘텀 상위 3개 밖의 분야입니다. 정밀도는 신규 후보 중 실제 진입 비율, 포착률은 실제 신규 진입 중 미리 선정한 비율입니다. 비용은 진입·청산 합계 0.10%p로 가정합니다.</p>" +
      tests +
      "<h2>발행 후 검증</h2><p>최근 병렬 기록 " +
      esc(data.latest ?? "없음") +
      (data.stale ? " · 기준일 불일치" : "") +
      "</p>" +
      stats(forward) +
      local,
  );
};
