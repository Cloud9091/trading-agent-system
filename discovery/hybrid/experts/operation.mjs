import { daily } from "../market/track.mjs";
import { budget, end, start } from "../ops/plan.mjs";
import { analyze } from "./analysis.mjs";
import { activeSources, init, latestRound, nextX, recall, remember, settings } from "./db.mjs";
import { refresh } from "./follow.mjs";
import { markPaper } from "./paper.mjs";
import { collectSources, recognize } from "./sources.mjs";

export async function collect(db, config = settings(), options) {
  init(db);
  const results = await collectSources(db, config, options);
  const ocr = recognize(db);
  return { results, ocr };
}
export async function review(db, paired = false) {
  init(db);
  const result = await analyze(db, { paired });
  if (result.status === "완료") await refresh(db);
  return result;
}
// The Mac timer wakes every minute. Missed slots never trigger catch-up bursts.
export function dueSources(db, config, now) {
  const due = (last, minutes) => !last || Date.parse(now) - Date.parse(last) >= minutes * 60000;
  const regular = due(recall(db, "collected"), config.interval || 30);
  const x = config.x ?? {};
  const xDue =
    (!x.trialUntil || Date.parse(now) < Date.parse(x.trialUntil)) && Date.parse(now) >= nextX(db, config);
  return activeSources(config).filter((source) => (source.startsWith("x:") ? xDue : regular));
}

// Use the existing research timer. It is independent of urgent risk delivery and Pages.
export async function scheduled(db, now) {
  const config = settings();
  if (!config.sources.length || now < start || now > end) return false;
  init(db);
  const day = now.slice(0, 10);
  const sources = dueSources(db, config, now);
  let changed = false;
  const tasks = [];
  if (sources.length) {
    const onlyX = sources.every((s) => s.startsWith("x:"));
    tasks.push(["수집", () => collect(db, { ...config, sources }, { onlyX })]);
  }
  const market = daily(db);
  const paired = new Date(now).getUTCDay() === 6 && now.slice(11, 16) >= "05:00";
  const ready = market?.recorded.slice(0, 10) === day && market.recorded <= now;
  const key = `attempt/${day}`;
  if ((paired || ready) && !recall(db, key) && !budget(db, now).hold) {
    tasks.push([
      "분석",
      async () => {
        remember(db, key, now);
        const report = await review(db, paired);
        if (report.status !== "완료") remember(db, "idle", report.status);
      },
    ]);
  }
  if (now.slice(11, 16) >= "21:15" && !recall(db, `close/${day}`) && latestRound(db)) {
    tasks.push([
      "성과",
      async () => {
        await refresh(db);
        markPaper(db, now);
        remember(db, `close/${day}`, now);
      },
    ]);
  }
  for (const [label, task] of tasks) {
    try {
      await task();
      remember(db, `error/${label}`, "");
    } catch (err) {
      const reason = /^Codex |^(claude|gemini) (authentication|quota)$|daily budget|unsettled call/.test(
        err.message,
      )
        ? err.message
        : "처리 오류";
      remember(db, `error/${label}`, `${now} ${label} ${reason}`);
    }
    changed = true;
  }
  return changed;
}
