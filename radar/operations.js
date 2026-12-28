const D = window.opsData;
const el = (id) => document.getElementById(id),
  esc = (x) =>
    String(x ?? "—")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
const num = (x) => (x == null ? "—" : x.toLocaleString("ko-KR"));
const time = (x) => new Date(x).toLocaleString("ko-KR", { hour12: false });
const val = (x, k, u, n = 1) => (x == null ? "—" : (x / k).toFixed(n) + " " + u);
const mib = (x) => val(x, 2 ** 20, "MiB"),
  gib = (x) => val(x, 2 ** 30, "GiB"),
  sec = (x) => val(x, 1000, "초");
const table = (cols, rows) =>
  rows.length
    ? '<div class="scroll"><table><thead><tr>' +
      cols.map((c) => "<th>" + esc(c) + "</th>").join("") +
      "</tr></thead><tbody>" +
      rows.map((row) => "<tr>" + row.map((v) => "<td>" + esc(v) + "</td>").join("") + "</tr>").join("") +
      "</tbody></table></div>"
    : "<p>측정 기록이 없습니다.</p>";
const coverage = (c) =>
  c ? ((100 * c.received) / c.total).toFixed(1) + "% (" + c.received + "/" + c.total + ")" : "—";
const last = D.runs.find((r) => r.action === "scheduled");
const warnings = [];
const audit = D.runs.find((r) => r.toss)?.toss;
if (audit) {
  const sessions = Object.entries(audit.calendar ?? {}).map(([country, s]) => [
    country,
    s.date,
    s.error ?? (s.closed ? "휴장" : time(s.open) + " ~ " + time(s.close)),
    s.previous,
    s.next,
  ]);
  el("toss").innerHTML =
    table(["시장", "현지 날짜", "정규장 (기기 시각)", "직전 거래일", "다음 거래일"], sessions) +
    "<p>" +
    esc(audit.error ?? "") +
    " " +
    esc(audit.date) +
    " 종가 · " +
    esc(audit.checked ?? 0) +
    "/" +
    esc(audit.total) +
    "개 비교 · " +
    esc(audit.thresholdPct) +
    "% 초과 또는 누락 " +
    esc(audit.issues?.length ?? 0) +
    "건</p>" +
    (audit.issues?.length
      ? table(
          ["종목", "확인 사항", "차이 (%)"],
          audit.issues.map((x) => [x.symbol, x.reason, x.diff]),
        )
      : "");
} else el("toss").textContent = "첫 교차 검증 대기";
if (!D.loaded) warnings.push("예약 등록 확인 필요");
if (last?.collection?.failed.length) warnings.push("수집 누락 " + last.collection.failed.join(", "));
if (last?.warning) warnings.push(last.warning);
if (last?.free < 10 * 2 ** 30) warnings.push("디스크 여유 10 GiB 미만");
if (last?.status === "실패") warnings.push(last.stage + " 단계 실패 · schedule-error.log 확인");
if (last && Date.now() - Date.parse(last.start) > 96 * 3600000) warnings.push("예약 실행 후 96시간 경과");
const next = new Date(D.created);
next.setHours(8, 15, 0, 0);
while (next <= new Date(D.created) || next.getDay() < 2) next.setDate(next.getDate() + 1);
el("summary").innerHTML =
  '<div class="row"><small>SECTOR RADAR　 /　 로컬 시험 운영</small><b>' +
  (D.loaded ? "예약 등록됨" : "등록 미확인") +
  "</b></div><h2>" +
  (last ? "최근 예약 작업 " + esc(last.status) + " · " + esc(sec(last.ms)) : "첫 예약 실행 대기") +
  "</h2><p>" +
  esc(
    last
      ? time(last.start) +
          " 시작　·　수집 " +
          coverage(last.collection) +
          "　·　시세 " +
          (last.date ?? "미확인")
      : "기록이 쌓이면 실행 내역이 표시됩니다.",
  ) +
  "</p><small>기본 일정　화–토 08:15 · Mac 현지 시간　 /　 모의 분석 전용" +
  (D.loaded ? "　·　다음 예정 " + (next.getMonth() + 1) + "월 " + next.getDate() + "일" : "") +
  "</small><br><em>" +
  esc(warnings.join("　·　")) +
  "</em>";
function paint() {
  const rows = D.runs.filter((r) => el("filter").value === "all" || r.action === "scheduled");
  el("count").textContent = "최근 " + rows.length + "건 · 최신순";
  el("metrics").innerHTML = [
    ["ms", "실행 시간", sec, "경과 시간"],
    ["peak", "최대 메모리", mib, "설치 " + gib(D.ram)],
    ["free", "디스크 여유", gib, "작업 볼륨"],
    ["storage", "운영 파일", mib, "DB " + mib(rows[0]?.db)],
  ]
    .map(([k, title, fmt, caption]) => {
      const points = rows
        .filter((r) => r[k] != null)
        .slice(0, 30)
        .reverse();
      const max = Math.max(1, ...points.map((r) => r[k]));
      return (
        "<article><small>" +
        title +
        "</small><strong>" +
        fmt(rows[0]?.[k]) +
        "</strong>" +
        (points.length < 2
          ? '<small class="first">' + (points.length ? "첫 측정" : "측정 대기") + "</small>"
          : '<svg viewBox="0 0 210 46" preserveAspectRatio="none" role="img" aria-label="최근 30회 ' +
            title +
            '">' +
            points
              .map((r, i) => {
                const h = Math.max(2, (44 * r[k]) / max);
                return (
                  '<rect x="' +
                  (210 - (points.length - i) * 7) +
                  '" y="' +
                  (46 - h) +
                  '" width="5" height="' +
                  h +
                  '" rx="2" fill="' +
                  (i === points.length - 1 ? "#00756b" : "#a8d9d1") +
                  '"><title>' +
                  time(r.start) +
                  " · " +
                  fmt(r[k]) +
                  "</title></rect>"
                );
              })
              .join("") +
            "</svg>") +
        "<small>" +
        caption +
        "</small></article>"
      );
    })
    .join("");
  el("history").innerHTML = table(
    ["시작", "작업", "결과", "소요", "CPU", "메모리", "수집률", "누락", "DB", "디스크 여유", "경로 / 상세"],
    rows.map((r) => [
      time(r.start),
      r.action,
      r.status,
      sec(r.ms),
      val(r.cpu, 1, "초", 2),
      mib(r.peak),
      coverage(r.collection),
      r.collection?.failed.join(", ") || "—",
      mib(r.db),
      gib(r.free),
      r.status === "실패" ? r.stage : (r.warning ?? (r.reused ? "기존 전망 재사용" : r.route)),
    ]),
  );
}
el("filter").onchange = paint;
paint();
el("budget").innerHTML = Object.entries(D.spent)
  .filter(([k]) => D.limits?.[k] > 0)
  .map(
    ([k, x]) =>
      "<article><small>" +
      { day: "오늘", week: "이번 주", month: "이번 달" }[k] +
      "</small><strong>" +
      num(x) +
      '</strong><meter value="' +
      x +
      '" max="' +
      D.limits?.[k] +
      '"></meter><small>한도 ' +
      num(D.limits?.[k]) +
      " · " +
      ((100 * x) / D.limits?.[k]).toFixed(1) +
      "%</small></article>",
  )
  .join("");
const roles = new Map();
for (const job of D.jobs)
  for (const a of job.details ?? []) {
    if (!a.steps) continue;
    const r = roles.get(a.name) ?? { steps: 0, input: 0, output: 0 };
    for (const k of ["steps", "input", "output"]) r[k] += a[k];
    roles.set(a.name, r);
  }
el("roles").innerHTML = table(
  ["역할", "모델 호출", "입력", "출력", "합계"],
  Array.from(roles, ([name, r]) => [name, r.steps, num(r.input), num(r.output), num(r.input + r.output)]),
);
el("jobs").innerHTML = table(
  ["뉴욕 날짜", "목적", "지정 역할", "상태", "소요", "토큰"],
  D.jobs.map((j) => [
    j.day,
    j.route,
    j.agents?.join(" · ") || "main",
    j.status,
    sec(j.ms),
    num(j.tokens) + (j.measured === false || j.status === "reserved" ? " (예약)" : ""),
  ]),
);
el("stamp").textContent =
  "생성 " + time(D.created) + " · 실행 후 새로고침 · 최근 90건 표시 · 운영 파일은 radar/state 기준";
