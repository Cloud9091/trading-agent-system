import { execution } from "../runtime/execution.mjs";
import { priorSessionQuote } from "../../../scripts/toss/calendar.mjs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { et } from "../market/prices.mjs";
import { daily, latest } from "../market/track.mjs";
import { environment } from "../runtime/codex.mjs";
import { workerSettings } from "../runtime/config.mjs";
import { claim, decide, plan, start } from "./plan.mjs";

function execute(file, args) {
  const run = spawnSync(
    process.execPath,
    [
      "--no-warnings",
      "--experimental-strip-types",
      fileURLToPath(new URL(`../${file}`, import.meta.url)),
      ...args,
    ],
    {
      cwd: fileURLToPath(new URL("../../../", import.meta.url)),
      env: {
        ...environment(),
        ...(file === "pulse.mjs" ? {} : workerSettings()),
        TRADING_PILOT_CHILD: "1",
        G15_MODE: execution.mode,
        G15_DISCOVERY: execution.discovery,
        TRADINGAGENTS_HOME: execution.home,
      },
      encoding: "utf8",
      timeout: file === "pulse.mjs" ? 160000 : 900000,
      killSignal: "SIGKILL",
    },
  );
  if (run.status === 0) return "";
  if (run.error?.code === "ETIMEDOUT") return "시간 초과";
  if (/authentication|login required/.test(run.stderr ?? "")) return "로그인 필요";
  if (/quota|daily budget|unsettled call/.test(run.stderr ?? "")) return "사용량 확인 필요";
  return "실행 오류";
}
function recordPulse(db, now) {
  const p = latest(db);
  if (!p || p.cut < now) throw Error("missing fresh pulse");
  const changed = new Set(p.changes);
  const alerts = p.risks.filter((x) => x.risk === 2 && changed.has(x.id));
  const signals = alerts.map((x) => ({
    id: x.id,
    available: x.available,
    observed: x.observed,
    lag: Math.round((Date.parse(x.observed) - Date.parse(x.available)) / 60000),
  }));
  const details = {
    cut: p.cut,
    feed: p.feedCount,
    added: p.changes.length,
    signals,
    gaps: p.gaps,
    session: p.market?.date,
    priceFresh:
      priorSessionQuote(p.sessions?.US, p.market, p.cut) ||
      (!!p.market?.indices.length && !p.market.stale && p.market.date === et(p.cut).slice(0, 10)),
    leads: p.leads.map((x) => x.id),
    reviews: p.jobs,
    waiting: p.calendar.filter((x) => x.status === "발표 확인 대기").map((x) => x.key),
  };
  return {
    state: p.gaps.some((x) => x.includes("기사 수집 실패"))
      ? "수집 장애"
      : p.gaps.length
        ? "일부 수집"
        : "완료",
    details,
  };
}
export function runSlot(db, lane, now, run = execute, clock = () => new Date().toISOString()) {
  if (now < start) return;
  const market = daily(db);
  const slot = claim(db, lane, now, plan(market?.calendar));
  if (!slot) return;
  let state = "실패",
    details = {};
  try {
    if (lane === "pulse") {
      const error = run("pulse.mjs", ["--online"]);
      if (error) details.error = error;
      else ({ state, details } = recordPulse(db, now));
    } else {
      const job = decide(db, slot, now, latest(db), market);
      if (job.hold) {
        state = "보류";
        details.reason = job.hold;
      } else {
        details.type = job.type;
        details.source = job.source;
        details.ranking = job.ranking;
        const error = run(job.file, job.args);
        if (error) details.error = error;
        else {
          const calls = db.all("SELECT kind,status FROM calls WHERE started>=?", Date.parse(now));
          details.calls = calls.length;
          state = calls.some((c) => c.status !== "ok") ? "확인 필요" : "완료";
          if (job.file === "market.mjs") details.market = daily(db)?.id;
          if (
            job.file === "watch.mjs" &&
            db.get("SELECT 1 FROM jobs WHERE kind='deep' AND status='unknown' ORDER BY rowid DESC LIMIT 1") &&
            !calls.length
          )
            state = "확인 필요";
        }
      }
    }
  } catch {
    details.error = "처리 오류";
  }
  const finished = clock();
  db.run(
    "UPDATE operations SET state=?,finished=?,details=? WHERE lane=? AND due=? AND state='실행 중'",
    state,
    finished,
    JSON.stringify(details),
    lane,
    slot.due,
  );
  return { slot: slot.due, lane, state, finished };
}
