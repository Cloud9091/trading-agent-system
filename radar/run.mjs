import { readFileSync, writeFileSync } from "node:fs";
import { brief } from "./brief.mjs";
import { budgeted } from "./control.mjs";
import { render } from "./dashboard.mjs";
import { finishMonitor, startMonitor } from "./monitor.mjs";
import { deploy } from "./pages.mjs";
import { execute, profile, valid } from "./pipeline.mjs";
import { issue } from "./predict.mjs";
import { ny, refresh, universe } from "./prices.mjs";
import { research } from "./research.mjs";
import { archivePrices, gradeShadow, observe } from "./shadow/live.mjs";
import { history, market, open, record, state } from "./store.mjs";
import { audit } from "./toss.mjs";

const [action = "view", id = "rotation"] = process.argv.slice(2);
if (!["update", "view", "ai", "scheduled", "brief", "forecast"].includes(action))
  throw Error("update | view | ai | scheduled | brief | forecast [profile]");
const cfg = profile(valid(id)),
  db = open();
const run = startMonitor(db, id, action);
try {
  const stamp = new Date(`${ny()}T00:00Z`);
  stamp.setUTCDate(stamp.getUTCDate() - ((stamp.getUTCDay() + 6) % 7));
  const week = stamp.toISOString().slice(0, 10);
  const shadow = id === "rotation" && !process.argv.includes("--no-shadow");
  if (shadow && ["update", "scheduled"].includes(action)) {
    try {
      archivePrices(db);
    } catch (e) {
      run.warning = "수정 전 시세 보관 실패";
      console.error(run.warning, e.message);
    }
  }
  if (action === "update" || action === "scheduled") {
    try {
      await refresh(db, (info) => {
        run.collection = info;
      });
    } finally {
      if (id === "rotation") {
        run.toss = await audit(db, run.collection?.failed).catch(() => ({ error: "교차 검증 실패" }));
        if (run.toss.error || run.toss.issues.length || run.toss.calendar.KR?.error)
          run.warning = "토스 교차 검증 확인 필요";
      }
    }
  }
  const m = market(db);
  run.date = m.date;
  run.stage = "시장 분석";
  const results = await execute(cfg, { market: m, universe });
  if (action !== "view" && Date.parse(ny()) - Date.parse(m.date) > 5 * 86400000)
    throw Error("SPY 데이터 지연. 신규 예측 중지");
  if (action !== "view") {
    const snapshot = { date: m.date, settings: cfg };
    if (cfg.v2?.enabled && results.forecast)
      record(db, id, "observation", m.date, { ...snapshot, ...results.ideas });
    else if (results.ideas) {
      record(db, id, "daily", m.date, { ...snapshot, ...results.ideas });
      record(db, id, "weekly", week, { ...snapshot, ...results.ideas });
    }
    if (results.allocation) record(db, id, "allocation", m.date, { ...snapshot, ...results.allocation });
  }
  const routed = action === "forecast" || action === "scheduled";
  run.stage = "전망 생성";
  const decision = routed ? await issue(db, id, cfg, results, universe, action === "forecast") : null;
  if (decision) {
    run.route = decision.route.name;
    run.reused = Boolean(decision.issued);
    if (decision.failure) run.warning = decision.failure;
  }
  const runAI = (route, options, q) =>
    cfg.v2
      ? budgeted(db, { id, date: m.date, route, options, limits: cfg.v2.limits }, () => research(q, options))
      : research(q, options);
  if (results.changes) {
    const ask =
      action === "brief" || (action === "scheduled" && (!decision || decision.route.name === "brief"))
        ? (q) => runAI("brief", { ...cfg.brief, agents: [], summary: true }, q)
        : null;
    const note = await brief(db, id, results.changes, cfg.brief, ask);
    const { status, model, headline, why, watch } = note;
    if (status === "unavailable") run.warning = "브리핑 미완료";
    results.brief = { status, model, headline, why, watch };
    console.log("change detection", results.changes.date, results.changes.events.length, status);
  }
  if (shadow && ["scheduled", "update", "forecast"].includes(action)) {
    try {
      gradeShadow(db, m);
      if (routed) await observe(db, m, results);
    } catch (e) {
      run.warning = "비교 모델 자료 미확인";
      console.error(run.warning, e.message);
    }
  }
  function publish() {
    run.stage = "대시보드 생성";
    render(db, id, cfg, m, results);
    const ai = history(db, id, "ai")[0];
    if (ai)
      writeFileSync(
        `${state + id}-${ai.period}.md`,
        "> 검증 기준 안내 — 아래 AI 원문의 기간 설명과 관계없이 뉴욕 발행일(" +
          ny(new Date(ai.issued)) +
          ") 다음 거래일 종가부터 5·20·60거래일 뒤 종가로 평가합니다. 시세 기준일은 " +
          ai.date +
          "입니다.\n\n" +
          ai.text,
      );
  }
  console.log(id, m.date, week, Object.keys(results));
  publish();
  if (action === "ai" || (action === "scheduled" && !cfg.v2?.enabled && process.argv.includes("--ai"))) {
    run.stage = "심층 분석";
    const options = cfg.research;
    if (!options) throw Error("Research not configured");
    if (record(db, id, "attempt", week, { date: m.date })) {
      try {
        const layer = { plugin: options.plugin, as: "report", options };
        const { report } = await execute(
          { layers: [layer] },
          {
            initial: results,
            market: m,
            universe,
            ask: (q) => runAI("deep", { ...options, skills: cfg.v2?.skills }, q),
          },
        );
        record(db, id, "ai", week, { ...report, settings: options });
        console.log(report.status, report.complete, report.usage, report.runs);
        if (!report.complete) process.exitCode = 2;
      } finally {
        publish();
      }
    } else console.log("AI already attempted", week);
  }
  if (action === "scheduled" && id === "rotation" && process.argv.includes("--pages") && !process.exitCode) {
    run.stage = "Pages 배포";
    const path = render(db, id, cfg, m, results, true);
    run.pages = deploy(readFileSync(path, "utf8"));
    console.log("Pages", run.pages);
  }
  run.status = process.exitCode ? "실패" : run.warning ? "주의" : "완료";
} finally {
  try {
    finishMonitor(db, id, cfg, run);
  } catch (error) {
    console.error("운영 기록 실패", error);
    process.exitCode = 1;
  }
  db.close();
}
