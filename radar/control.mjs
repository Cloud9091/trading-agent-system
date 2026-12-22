import { ny } from "./prices.mjs";
import { history, record } from "./store.mjs";
export function weekOf(day) {
  const d = new Date(day + "T00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
export function routing(data, weekly, previous = []) {
  if (weekly) return { name: "forecast", reason: "주간 전망" };
  const events = data?.events.filter((e) => !previous.includes(e.id + "-" + e.phase)) ?? [];
  if (!events.length) return { name: "monitor", reason: "새 전환 없음" };
  const has = (ids) => events.filter((e) => ids.includes(e.id)).length;
  if (has(["XLF", "XLRE", "XLU"]) >= 2) return { name: "macro", reason: "금리 민감 섹터 동시 전환" };
  if (has(["AIQ", "SMH", "SKYY", "SRVR", "GRID", "COPX", "URA"]) >= 2)
    return { name: "supply", reason: "연관 테마 동시 전환" };
  if (events.some((e) => e.group === "sector")) return { name: "rotation", reason: "섹터 주도권 전환" };
  return { name: "brief", reason: "테마 변화 요약" };
}
export function usage(db, day = ny()) {
  const receipts = new Map(history(db, "@budget", "receipt").map((r) => [r.period, r]));
  const spent = { day: 0, week: 0, month: 0 };
  const jobs = history(db, "@budget", "reserve").map((job) => {
    const r = receipts.get(job.period);
    const tokens = r?.used ?? job.tokens;
    if (job.day === day) spent.day += tokens;
    if (weekOf(job.day) === weekOf(day)) spent.week += tokens;
    if (job.day.slice(0, 7) === day.slice(0, 7)) spent.month += tokens;
    return {
      day: job.day,
      route: job.route,
      status: r?.status ?? "reserved",
      tokens,
      ms: r?.ms,
      agents: job.agents,
      details: r?.details,
      measured: r?.measured,
    };
  });
  return { spent, jobs };
}
export async function budgeted(db, { id, route, date, options, limits }, invoke) {
  const key = [id, date, route].join("/"),
    day = ny();
  db.exec("BEGIN IMMEDIATE");
  try {
    const { spent } = usage(db, day);
    for (const [k, v] of Object.entries(spent)) {
      if (
        !Number.isSafeInteger(limits[k]) ||
        !Number.isSafeInteger(options.tokens) ||
        options.tokens <= 0 ||
        v + options.tokens > limits[k]
      )
        throw Error("budget " + k);
    }
    if (
      !record(db, "@budget", "reserve", key, { day, route, tokens: options.tokens, agents: options.agents })
    )
      throw Error("duplicate");
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  let result;
  try {
    result = await invoke();
    return result;
  } finally {
    const used = result?.usage?.inputTokens + result?.usage?.outputTokens;
    record(db, "@budget", "receipt", key, {
      status: result?.status ?? "error",
      ms: result?.ms,
      measured: Number.isSafeInteger(used) && used > 0,
      details: Object.values(result?.runs ?? {}).map(({ name, steps, input, output, done }) => ({
        name,
        steps,
        input,
        output,
        done,
      })),
      used: Number.isSafeInteger(used) && used > 0 ? used : options.tokens,
    });
  }
}
