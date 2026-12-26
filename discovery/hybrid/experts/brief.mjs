import { esc as e, link } from "../report.mjs";
import { latestRound, nextX, posts, privateTable, recall, settings } from "./db.mjs";
import { lastMark } from "./follow.mjs";

const kst = (t) =>
  t ? new Date(Date.parse(t) + 32400000).toISOString().slice(5, 16).replace("T", " ") : "미확인";
const line = (k, v) => (v ? `<p><b>${k}</b>　${e(v)}</p>` : "");
const pct = (x) => (Number.isFinite(x) ? `${x.toFixed(1)}%` : "미확인");
export function chronology(db, cut) {
  // Ticker overlap measures timing only, not agreement about causation.
  const first = new Map();
  for (const r of db.all("SELECT kind,issued,body FROM expert_rounds WHERE issued<=? ORDER BY issued", cut)) {
    const a = JSON.parse(r.body).answer;
    const arm = {
      blind: "independent",
      independent: "independent",
      augmented: "augmented",
      combined: "combined",
    }[r.kind];
    if (!arm) continue;
    for (const path of a.ideas ?? a.paths ?? []) {
      for (const symbol of path.symbols ?? []) {
        if (!first.has(symbol)) first.set(symbol, {});
        const dates = first.get(symbol);
        dates[arm] ??= r.issued;
      }
    }
  }
  return first;
}
function recentQuotes(db, now, active) {
  const entries = db
    .all(
      `SELECT source,body FROM expert_posts WHERE seq IN
     (SELECT max(seq) FROM expert_posts WHERE observed<=? AND source LIKE 'x:%'
      AND source IN (SELECT value FROM json_each(?)) GROUP BY origin)
     AND json_extract(body,'$.quote') IS NOT NULL
     AND NOT coalesce(json_extract(body,'$.restricted'),0)
     AND NOT coalesce(json_extract(body,'$.withdrawn'),0)
     ORDER BY published DESC LIMIT 12`,
      now,
      JSON.stringify([...active]),
    )
    .map((row) => ({ ...JSON.parse(row.body), source: row.source }));
  if (!entries.length) return "";
  return `<details class="sub"><summary>최근 X 인용글 · ${entries.length}건</summary><small>시각은 KST 기준입니다. 공유만으로 동의 여부를 알 수 없습니다.</small>${entries
    .map((x) => {
      const q = x.quote;
      const ocr = (q.media ?? [])
        .map((m) => m.file && JSON.parse(recall(db, `ocr/${m.file}`) || "null"))
        .filter(Boolean)
        .join("\n");
      return `<div class="item"><small>${e(x.source)} · ${kst(x.published)} ${x.url ? link(x.url, "게시글") : ""}</small>
      ${line("계정 본문", x.text || "본문 없음")}
      <small>@${e(q.handle)} · ${kst(q.published)} ${q.url ? link(q.url, "인용 원문") : ""}</small>
      ${line(q.verified ? "인용 원문 확인" : q.preview ? "인용 본문 일부" : "인용 카드", q.text || "이미지 게시글")}
      ${q.attachments ? line(`인용 이미지 ${q.attachments}장 · 자동 판독`, ocr || "판독 결과 없음") : ""}</div>`;
    })
    .join("")}</details>`;
}
function xTrial(db, now, config) {
  const x = config.x;
  if (!x?.trialUntil) return "";
  const end = Date.parse(x.trialUntil);
  const next = nextX(db, config);
  const history = db
    .all("SELECT value FROM expert_state WHERE key LIKE 'x/trial/%'")
    .map(({ value }) => JSON.parse(value))
    .filter((run) => run.trialUntil === x.trialUntil && run.completed <= now);
  const due = next && next > Date.parse(now) ? `${kst(new Date(next).toISOString())} 이후` : "예약 대기";
  const state = Date.parse(now) >= end ? "종료" : next >= end ? "추가 실행 없음" : `다음 수집 ${due}`;
  return line(
    "X 시험 운영",
    [
      `${x.interval || config.interval || 30}분 주기 · 계정 간 ${x.accountDelaySeconds ?? 30}초 · 글 간 ${x.postDelaySeconds ?? 8}초`,
      `${state} · 종료 ${kst(x.trialUntil)} KST`,
      `총 ${history.length}회 · 전 계정 완료 ${history.filter((r) => r.accounts === r.complete && !r.limited).length}회`,
      `요청 제한 ${history.filter((r) => r.limited).length}회 · 재사용 ${history.reduce((n, r) => n + r.reused, 0)}건`,
    ].join(" · "),
  );
}
export function privateBrief(db, now = new Date().toISOString(), config = settings()) {
  if (!privateTable(db)) return;
  const r = latestRound(db, "combined", now),
    m = lastMark(db);
  const active = new Set(config.sources);
  const health = db.all("SELECT * FROM expert_health ORDER BY source").filter((x) => active.has(x.source));
  const cycle = JSON.parse(recall(db, "x/lifecycle") || "null");
  const seconds = (ms) => (ms == null ? "미확인" : `${(ms / 1000).toFixed(2)}초`);
  const chrome =
    cycle &&
    [
      `${kst(cycle.completed)} · ${cycle.complete == null ? cycle.accounts : `${cycle.complete}/${cycle.accounts}`}계정 · ${cycle.posts}건`,
      `재사용 ${cycle.reused ?? 0}건`,
      `실행 ${seconds(cycle.launchMs)}`,
      `수집 ${seconds(cycle.collectMs)}`,
      `탭 정리 ${seconds(cycle.tabCloseMs)}`,
      `종료 ${seconds(cycle.closeMs)}`,
      cycle.verified
        ? cycle.exit === "normal"
          ? "프로세스 종료 확인"
          : `${cycle.exit} 후 종료 확인`
        : "종료 확인 필요",
    ].join(" · ");
  const status = ["수집", "분석", "성과"]
    .map((x) => recall(db, `error/${x}`))
    .filter(Boolean)
    .join(" · ");
  const risk = JSON.parse(recall(db, "risk") || "{}");
  const paper = JSON.parse(recall(db, "paper") || "{}");
  const trial = Object.entries(paper)
    .map(([a, x]) => `${a} ${x.value.toFixed(2)}${x.gap ? " 시세 공백" : ""}`)
    .join(" · ");
  const urgent = posts(db, now, 24).filter(
    (x) =>
      active.has(x.source) &&
      !x.withdrawn &&
      !x.restricted &&
      /급락|정책 충격|부도|지급 불능|가이던스 하향|비상 금리|파산|거래 정지|수주 취소|credit downgrade|bankruptcy|emergency rate/i.test(
        x.text,
      ),
  );
  const review = urgent.length
    ? `<h3>긴급 확인할 계정 글 · 미검증</h3>${urgent
        .slice(0, 4)
        .map((x) => line(kst(x.published), x.text.slice(0, 110)) + (x.url ? link(x.url, "원글") : ""))
        .join("")}`
    : "";
  const quoteSection = recentQuotes(db, now, active);
  const privateOnly = `${review}${quoteSection}<h3>위험과 모의 관찰</h3>${line("시장 충격", risk.phase || "별도 제한 신호 없음")}${line("A~D 관찰 지수", trial || "발행 후 첫 종가 대기")}<small>시작값 100, 조정 종가 기준 비용 전 관찰용 비교입니다. 주문과 체결은 없습니다.</small><h3>지정 계정 수집 상태</h3>${xTrial(db, now, config)}${line("최근 처리", status)}${line("X 수집용 Chrome", chrome)}${health.map((x) => line(e(x.source), `${x.status} · 신규/수정 ${x.added}건 · 확인 ${kst(x.at)} · 최근 글 ${kst(x.latest)}`)).join("")}`;
  if (!r) return { urgent: urgent.length, title: "글 수집 중 · 종합 판단 대기", html: privateOnly };
  const deep = JSON.parse(recall(db, `deep/${recall(db, "lastDeep")}`) || "null");
  const report = deep?.report.cases[0];
  const a = r.answer;
  const timings = Array.from(chronology(db, now))
    .slice(-30)
    .map(([symbol, x]) =>
      line(e(symbol), `독립 ${kst(x.independent)} · 글 추가 ${kst(x.augmented)} · 종합 ${kst(x.combined)}`),
    )
    .join("");
  const timingSection = timings
    ? `<details class="sub"><summary>종목별 최초 언급 시각 · KST</summary><small>시각은 모델별 첫 기록 기준입니다. 같은 종목이라도 수혜 논리가 다른 경우가 있습니다.</small>${timings}</details>`
    : "";
  const title =
    (r.input.paired ? "동일 자료 비교" : r.input.independent ? "독립 판단과 대조" : "독립 비교 미판정") +
    " · " +
    r.input.claims.length +
    "건 검토 · " +
    kst(r.issued) +
    " KST";
  const paths = a.paths
    .map((x) => {
      const cited = x.sources
        .map((key) => {
          const index = Number(key.slice(1)),
            rev = r.input.revisions[index];
          const post = db.get("SELECT * FROM expert_posts WHERE rev=?", rev);
          if (!post) return "";
          const data = JSON.parse(post.body);
          return `<small>${e(key)} · ${e(post.source)} · 게시 ${kst(post.published)} · 수집 ${kst(post.received)} · 시스템 입수 ${kst(post.observed)} KST ${data.preview ? "요약" : ""} ${data.url ? link(data.url, "원문") : ""}</small>`;
        })
        .join("<br>");
      const evidence = x.publicEvidence.map((v) => link(v.url, v.fact)).join(" ");
      return `<div class="item"><h3>${e(x.change)} · ${e(x.sector)}　${e(x.symbols.join(" · "))}</h3>
 ${line("수혜 경로", x.chain)}${line("글의 주장", x.expertClaim)}${line("추가 추론", x.additionalInference)}${line("공통점", x.common)}${line("차이", x.difference)}${line("판단 근거", x.why)}${line("1~3개월", x.rotation)}${line("3~12개월", x.growth)}${line("다음 확인", x.catalyst)}${line("기각 조건", x.invalid)}${cited}${evidence}</div>`;
    })
    .join("");
  const scores =
    m?.scores
      .map((s) =>
        line(
          { combined: "종합", independent: "독립", augmented: "글 추가" }[s.kind],
          s.sector +
            " · " +
            (s.proxy || "") +
            " " +
            s.lead +
            " · " +
            (s.returns
              .filter((x) => x.status === "관찰")
              .map((x) => `${x.day}일 ${pct(x.ret)} (SPY 대비 ${x.excess.toFixed(1)}%p)`)
              .join(", ") || "성과 대기"),
        ),
      )
      .join("") ?? "";
  const quotes = m
    ? Object.entries(m.quotes)
        .map(([symbol, b]) => {
          const f = m.firms.find((x) => x.symbol === symbol),
            event = m.events.find((x) => x.symbol === symbol);
          return (
            line(
              e(symbol),
              b.date +
                " · 20일 " +
                pct(b.change20) +
                (b.revision === "final" ? "" : " 잠정") +
                " · 거래량 " +
                (b.volume?.toLocaleString("ko") ?? "미확인") +
                (f?.values
                  ? ` · 분기 매출 변화 ${pct(f.values.salesChange)}`
                  : f
                    ? " · 분기 비교 미확인"
                    : "") +
                (event?.day ? ` · 발표 예정 ${event.day}` : ""),
            ) + (f?.values ? link(f.values.current.url, "제출 자료") : "")
          );
        })
        .join("")
    : "";
  return {
    title,
    urgent: urgent.length,
    issued: r.issued,
    answer: a,
    html: `
 ${line("기준", `${kst(r.cut)} KST · ${r.input.pending}건 대기`)} 
 ${line("독립 판단", r.input.independent?.thesis || "미판정")}${line("게시글 추가", r.input.withPosts?.thesis)}
 ${line("종합 판단", a.thesis)}${line("위험", a.risk)}${line("복귀 조건", a.recovery)}
 ${paths}${line("최근 공시 심층 조사", report?.critic?.answer.verdict ?? report?.rounds[0]?.answer.thesis)}${line("놓친 기회", a.missed)}${line("다음에 물을 질문", a.lesson)}${line("한계", a.limits)}
 ${timingSection}<details class="sub"><summary>시세·공시와 발굴 성과</summary>${quotes}${scores}<small>관찰 후보의 조정 종가 기준. 최초 비교군은 대용 지표이며 계좌 수익률과 구분합니다.</small></details>
 ${privateOnly}`,
  };
}
