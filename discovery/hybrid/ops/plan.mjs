import { execution } from "../runtime/execution.mjs";
import { nextQuestion } from "../experts/deep.mjs";
import profile from "../memory/research.json" with { type: "json" };

// Fixed pilot only. Winter ET, including the NYSE early close on Dec 24.
// https://www.nyse.com/trade/hours-calendars
export const sessions = [
  "2026-12-23",
  "2026-12-24",
  "2026-12-28",
  "2026-12-29",
  "2026-12-30",
  "2026-12-31",
  "2027-01-04",
  "2027-01-05",
  "2027-01-06",
  "2027-01-07",
];
const minute = 60000;
const at = (day, m) => new Date(Date.parse(`${day}T00:00:00-05:00`) + m * minute).toISOString();
export const start = at(sessions[0], 570),
  end = at(sessions.at(-1), 1050);
export const cap = profile.tokenCap;

export function plan(calendar = []) {
  const slots = new Map();
  function add(lane, due, kind) {
    if (due >= start && due <= end) slots.set(lane + due, { lane, due, kind });
  }
  for (let d = Date.parse(sessions[0]); d <= Date.parse(sessions.at(-1)); d += 86400000) {
    const date = new Date(d).toISOString().slice(0, 10);
    const session = sessions.includes(date);
    const close = date === "2026-12-24" ? 780 : 960;
    for (let m = 0; m < 1440; m += 240) add("pulse", at(date, m), "휴장·시간외");
    if (!session) continue;
    for (let m = 480; m <= close + 60; m += 15)
      add("pulse", at(date, m), m < 570 ? "장전" : m < close ? "장중" : "마감 확인");
    add("research", at(date, 495), new Date(d).getUTCDay() === 1 ? "주간 탐색" : "시장 탐색");
    add("research", at(date, close + 45), "심층 조사");
  }
  for (const x of calendar) {
    if (!x.time || !Number.isFinite(Date.parse(x.time))) continue;
    const mark = Math.floor(Date.parse(x.time) / (5 * minute)) * 5 * minute;
    for (const delta of [-5, 5, 10])
      add("pulse", new Date(mark + minute * delta).toISOString(), delta < 0 ? "발표 전" : "발표 후");
  }
  return [...slots.values()].sort((a, b) => a.due.localeCompare(b.due));
}

export function claim(db, lane, now, slots) {
  const age = lane === "pulse" ? 4 : 20;
  return db.tx(() => {
    db.run(
      "UPDATE operations SET state='중단',finished=? WHERE lane=? AND state='실행 중' AND started<?",
      now,
      lane,
      new Date(Date.parse(now) - age * minute).toISOString(),
    );
    if (db.get("SELECT 1 FROM operations WHERE lane=? AND state='실행 중'", lane)) return;
    const due = slots.filter((x) => x.lane === lane && x.due <= now);
    const current = due.at(-1);
    const last = db.get("SELECT MAX(due) last FROM operations WHERE lane=?", lane).last;
    let run;
    for (const x of due) {
      if (last && x.due <= last) continue;
      const delta = (Date.parse(now) - Date.parse(x.due)) / minute;
      const limit =
        lane === "pulse" ? (x.kind === "휴장·시간외" ? 240 : 15) : x.kind === "심층 조사" ? 90 : 360;
      const live = x === current && delta < limit && now <= end;
      db.run(
        "INSERT INTO operations(lane,due,kind,state,started) VALUES(?,?,?,?,?)",
        lane,
        x.due,
        x.kind,
        live ? "실행 중" : "누락",
        live ? now : null,
      );
      if (live) run = x;
    }
    return run;
  });
}
// Estimate before optional work. An accepted response can exceed the forecast.
export function optionalBudget(db, now, { estimate, reserve = 0 }) {
  const state = budget(db, now);
  if (state.hold) return state.hold;
  if (!Number.isSafeInteger(estimate) || estimate <= 0 || !Number.isSafeInteger(reserve) || reserve < 0)
    return "예상 사용량 없음";
  return state.total + estimate + reserve > cap ? "운영 예산 우선" : "";
}
export function optionalEstimate(db, now, kind, reserve) {
  const history = db.all(
    "SELECT usage FROM calls WHERE kind=? AND status='ok' AND day<=? ORDER BY started DESC LIMIT 5",
    kind,
    now.slice(0, 10),
  );
  const estimate = Math.max(0, ...history.map((r) => JSON.parse(r.usage)?.tokens ?? 0));
  return { estimate, reserve, hold: optionalBudget(db, now, { estimate, reserve }) };
}
export function budget(db, now) {
  const rows = db.all("SELECT kind,status,usage FROM calls WHERE day=?", now.slice(0, 10));
  const total = rows.reduce((s, x) => s + (JSON.parse(x.usage)?.tokens ?? 0), 0);
  const hold = rows.some((r) => r.kind !== "insight" && r.status !== "ok")
    ? "사용량 미확인"
    : total >= cap
      ? "일일 예산 도달"
      : "";
  return {
    total,
    hold,
    market: rows.some((r) => r.kind === "market"),
    deep: rows.some((r) => ["search", "counter"].includes(r.kind)),
  };
}
// Rank only independent leads. Never promote a privately observed symbol into this queue.
export function prioritize(items, used, now) {
  const grouped = new Map();
  for (const x of items) {
    if (!x.incident || used.has(x.incident.url)) continue;
    const key =
      x.eventKey || x.incident.event?.toLowerCase().replace(/[^a-z가-힣0-9]/g, "") || x.incident.url;
    const hours = Math.max(0, (Date.parse(now) - Date.parse(x.available || now)) / 3600000);
    const factors = {
      urgency: x.risk === 2 ? 40 : x.risk ? 15 : 0,
      newPath: x.links?.length ? 0 : 14,
      evidence: x.proof === "match" ? 10 : 0,
      waiting: Math.min(12, Math.floor(hours)),
      catalyst:
        /order|contract|approval|guidance|launch|acquisition|breakthrough|수주|승인|가이던스|출시|계약|병목|증설/i.test(
          x.incident.event,
        )
          ? 12
          : 0,
      scope: Math.min(3, x.symbols?.length || 0) * 2,
    };
    const score = Object.values(factors).reduce((a, b) => a + b, 0);
    if (!grouped.has(key) || grouped.get(key).score < score) grouped.set(key, { ...x, factors, score });
  }
  return Array.from(grouped.values()).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}
export function decide(db, slot, now, pulse, market) {
  const b = budget(db, now);
  if (b.hold) return { hold: b.hold };
  if (slot.kind !== "심층 조사")
    return b.market
      ? { hold: "오늘 탐색 사용" }
      : { file: "market.mjs", args: ["--online"], type: "시장 탐색" };
  if (b.deep) return { hold: "오늘 심층 사용" };
  const p2 = db.get(
    "SELECT priority FROM jobs WHERE kind='deep' AND status IN ('ready','budget','running') ORDER BY priority DESC LIMIT 1",
  );
  const used = new Set(
    db
      .all(
        "SELECT json_extract(details,'$.source') url FROM operations WHERE lane='research' AND details IS NOT NULL",
      )
      .map((r) => r.url),
  );
  const fresh = (t) => t && Date.parse(now) - Date.parse(t) < 86400000 && Date.parse(t) <= Date.parse(now);
  const daily = fresh(market?.recorded)
    ? db
        .all(
          "SELECT id,payload FROM market_actions WHERE view_id=? AND kind='research' AND status='ready'",
          market.id,
        )
        .map((r) => ({ id: r.id, folder: "market", available: market.recorded, ...JSON.parse(r.payload) }))
    : [];
  const leads = fresh(pulse?.cut)
    ? pulse.leads
        .filter((x) => fresh(x.available) && db.get("SELECT 1 FROM latest_signals WHERE id=?", x.id))
        .map((x) => ({ ...x, folder: "pulse" }))
    : [];
  const [pick, ...waiting] = prioritize([...daily, ...leads], used, now);
  const index = sessions.indexOf(slot.due.slice(0, 10));
  // Keep the existing urgent review and autonomous research slots.
  if (!p2 || (p2.priority < 90 && index % 3 !== 2)) {
    const q = nextQuestion(db);
    if (q && (!pick || (index % 3 === 1 && q.priority >= 70)))
      return { file: "expert.mjs", args: ["deep"], type: "공시 추가 조사" };
  }
  if (pick && !(p2 && (p2.priority >= 90 || index % 3 === 2))) {
    return {
      file: "run.mjs",
      args: [`evaluation/g15/${execution.mode}/${pick.folder}/requests/${pick.id}.json`, "--online"],
      type: "신규 발굴",
      ranking: { score: pick.score, factors: pick.factors, waiting: waiting.map((x) => [x.id, x.score]) },
      source: pick.incident.url,
    };
  }
  if (!db.get("SELECT 1 FROM paths")) return { hold: "조사 후보 없음" };
  return { file: "watch.mjs", args: ["--online", "--deep"], type: "기존 가설" };
}
