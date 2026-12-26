import { hash } from "../store.mjs";
import { mean } from "./regime.mjs";
import { close, series, session, settled } from "./tape.mjs";
export const horizons = [5, 21, 63, 126, 252];
export function firstBar(bars, issued) {
  const { day, minute } = session(issued);
  let next = day;
  if (minute >= 570 || !close(next)) next = nextDay(next);
  return bars.findIndex((x) => x.day === next);
}
function nextDay(d) {
  for (let i = 0; i < 10; i++) {
    d = new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10);
    if (close(d)) return d;
  }
  return null;
}
function windowAfter(bars, at, n) {
  const start = firstBar(bars, at);
  if (start < 0 || start + n > bars.length) return [];
  const rows = bars.slice(start, start + n);
  return rows.every((x, i) => !i || x.day === nextDay(rows[i - 1].day)) ? rows : [];
}
export function forward(prices, calendar) {
  const byDay = new Map(prices.map((x) => [x.day, x]));
  const obs = calendar.map((d) => byDay.get(d));
  const entry = obs[0]?.open;
  if (!entry || !obs.every((x) => x?.close > 0)) return null;
  const path = obs.map((x) => x.close / entry - 1);
  return {
    start: calendar[0],
    end: calendar.at(-1),
    net: path.at(-1),
    low: Math.min(...path),
    high: Math.max(...path),
  };
}
function median(values) {
  const sorted = values.sort((a, b) => a - b),
    mid = Math.floor(values.length / 2);
  return (sorted[mid] + sorted[sorted.length - mid - 1]) / 2;
}
function leadTest(prices, calendar, pool, spy) {
  const metrics = new Map();
  for (const s of pool) {
    const tape = prices(s);
    const r = forward(tape, calendar);
    const i = tape.findIndex((x) => x.day === calendar[0]);
    if (!r || i < 22) continue;
    const old = tape.slice(i - 20, i).map((x) => x.turnover);
    const after = tape.slice(i, i + calendar.length).map((x) => x.turnover);
    if (!old.concat(after).every((x) => x > 0) || after.length !== calendar.length) continue;
    metrics.set(s, {
      ...r,
      prior: tape[i - 1].close / tape[i - 22].close - 1,
      ratio: mean(after) / mean(old),
    });
  }
  if (metrics.size < 5 || metrics.size < pool.length * 0.9) return { graded: false, coverage: metrics.size };
  const best = (k) =>
    new Set(
      [...metrics]
        .sort((a, b) => b[1][k] - a[1][k] || a[0].localeCompare(b[0]))
        .slice(0, Math.floor(metrics.size / 5))
        .map(([s]) => s),
    );
  const strong = best("net"),
    recent = best("prior"),
    med = median([...metrics.values()].map((r) => r.ratio));
  const hit = [...metrics.keys()].filter(
    (s) =>
      strong.has(s) &&
      !recent.has(s) &&
      metrics.get(s).net > Math.max(0, spy.net) &&
      metrics.get(s).ratio >= 1.25 * med,
  );
  return { graded: true, coverage: metrics.size, universe: [...metrics.keys()], hit };
}
export function delivered(db, card, arm) {
  if (!card.arms) return card.issued;
  const t = db.get("SELECT at FROM swing_delivery WHERE release=? AND arm=?", card.id, arm)?.at;
  if (t || card.localDelivery) return t;
  return arm === "I" ? card.issued : card.personalAt;
}
export function grade(db, cut) {
  const until = settled(cut);
  if (!until) return 0;
  const cache = new Map(),
    prices = (s) => {
      if (!cache.has(s)) cache.set(s, series(db, s, until));
      return cache.get(s);
    };
  const benchmark = prices("SPY");
  let done = 0;
  const tasks = db.all("SELECT DISTINCT release,arm,horizon FROM swing_marks WHERE status!='done'");
  // A published empty slate still contributes a 21-session observation.
  for (const row of db.all("SELECT id,body FROM swing_runs")) {
    const c = JSON.parse(row.body);
    for (const [arm, slate] of Object.entries(c.arms)) {
      if (!slate.all.length && !db.get("SELECT 1 FROM swing_cohorts WHERE release=? AND arm=?", row.id, arm))
        tasks.push({ release: row.id, arm, horizon: 21 });
    }
  }
  const scores = new Map();
  for (const r of tasks) {
    const saved =
      db.get("SELECT body FROM swing_runs WHERE id=?", r.release) ??
      db.get("SELECT body FROM swing_pairs WHERE id=?", r.release);
    const card = JSON.parse(saved.body);
    const at = delivered(db, card, r.arm);
    if (!at) continue;
    const calendar = windowAfter(benchmark, at, r.horizon).map((x) => x.day);
    if (!calendar.length) continue;
    const spy = forward(benchmark, calendar);
    if (!spy) continue;
    const key = calendar[0] + hash(card.screen.pool);
    if (r.horizon === 21 && !scores.has(key))
      scores.set(key, leadTest(prices, calendar, card.screen.pool, spy));
    const cohort = r.horizon === 21 ? scores.get(key) : null;
    const slate = (card.arms ?? card)[r.arm];
    for (const x of slate.all) {
      const relative = forward(prices(x.relativeTo), calendar);
      const perf = forward(prices(x.symbol), calendar);
      const body = perf
        ? {
            ...perf,
            excess: perf.net - spy.net,
            peer: relative ? perf.net - relative.net : null,
            checked: cut,
            lead: cohort?.universe?.includes(x.symbol) ? cohort.hit.includes(x.symbol) : null,
          }
        : { checked: cut, reason: "시가 또는 관찰 일봉 누락" };
      const changed = db.run(
        "UPDATE swing_marks SET status=?,body=? WHERE release=? AND arm=? AND symbol=? AND horizon=? AND status!='done'",
        perf ? "done" : "gap",
        JSON.stringify(body),
        r.release,
        r.arm,
        x.symbol,
        r.horizon,
      );
      if (perf) done += changed.changes;
    }
    if (cohort)
      db.run("INSERT OR IGNORE INTO swing_cohorts VALUES(?,?,?)", r.release, r.arm, JSON.stringify(cohort));
  }
  return done;
}
export function feedback(db, id, symbol, action, note = "", price = null, at = new Date().toISOString()) {
  const row = db.get("SELECT * FROM swing_runs WHERE id=?", id);
  if (
    !row ||
    !["관심", "보류", "제외", "매수", "일부 회수", "정리", "근거 확인", "가설 반증"].includes(action) ||
    note.length > 1000 ||
    !Number.isFinite(Date.parse(at)) ||
    Date.parse(at) < Date.parse(row.issued) ||
    Date.parse(at) > Date.now()
  )
    throw Error("잘못된 기록");
  const card = JSON.parse(row.body);
  if (
    ![card.arms.I, ...(card.personalAt && card.personalAt <= at ? [card.arms.S] : [])].some((s) =>
      s.all.some((x) => x.symbol === symbol),
    )
  )
    throw Error("미발행 기업");
  if (
    (price != null || ["매수", "일부 회수", "정리"].includes(action)) &&
    !(Number.isFinite(price) && price > 0)
  )
    throw Error("체결가 확인 필요");
  db.run(
    "INSERT INTO swing_feedback(release,symbol,action,at,body) VALUES(?,?,?,?,?)",
    id,
    symbol,
    action,
    at,
    JSON.stringify({ note, price }),
  );
}
export function report(db) {
  const runs = db.all("SELECT body FROM swing_runs ORDER BY issued").map((x) => JSON.parse(x.body));
  const records = [],
    misses = [],
    risk = [],
    pairs = db.all("SELECT id,body FROM swing_pairs ORDER BY cut").map((x) => {
      const p = JSON.parse(x.body);
      const pairedNet = (arm) => {
        const top = p[arm].all.filter((y) => p[arm].top.includes(y.identity)).map((y) => y.symbol);
        const complete = db
          .all(
            "SELECT symbol,body FROM swing_marks WHERE release=? AND arm=? AND horizon=21 AND status='done'",
            x.id,
            arm,
          )
          .filter((y) => top.includes(y.symbol));
        return complete.length === top.length ? mean(complete.map((y) => JSON.parse(y.body).net)) : null;
      };
      return {
        cut: p.cut,
        paired: true,
        independentNet: pairedNet("B"),
        expertNet: pairedNet("P"),
        ...p.changes,
      };
    }),
    seen = new Set();
  const raw = series(db, "SPY", "9999"),
    sessions = raw.map((x) => x.day);
  let next = -1;
  for (const c of runs) {
    const pos = sessions.indexOf(c.day);
    const first = delivered(db, c, "I");
    if (!first) continue;
    const delivery = session(first);
    const fixed =
      c.kind === "market" && Boolean(delivery.end) && delivery.minute < 570 && pos >= 0 && pos >= next;
    if (fixed) next = pos + 5;
    const saved = db.all("SELECT * FROM swing_marks WHERE release=? AND horizon=21", c.id);
    for (const [arm, slate] of Object.entries(c.arms)) {
      const visible = delivered(db, c, arm);
      if (!visible) continue;
      const cohort = db.get("SELECT body FROM swing_cohorts WHERE release=? AND arm=?", c.id, arm);
      const sample = cohort && JSON.parse(cohort.body);
      const data = sample?.graded ? sample : null;
      const shown = slate.all.filter((x) => slate.top.includes(x.identity));
      const hits = (names) => (data ? names.filter((s) => data.hit.includes(s)).length : null);
      const fresh = shown.filter((x) => !seen.has(arm + x.symbol));
      const count = (names) => (data ? names.filter((s) => data.universe.includes(s)).length : null);
      const picks = shown.map((x) => x.symbol);
      const ranked = [
        ...new Set(slate.all.filter((x) => !["expired", "rejected"].includes(x.status)).map((x) => x.symbol)),
      ];
      const chosen = db
        .all("SELECT DISTINCT symbol FROM swing_feedback WHERE release=? AND action='매수'", c.id)
        .map((x) => x.symbol);
      const rows = saved.filter((x) => x.arm === arm && x.status === "done");
      const net = (names) =>
        mean(rows.filter((x) => names.includes(x.symbol)).map((x) => JSON.parse(x.body).net));
      records.push({
        id: c.id,
        day: c.day,
        arm,
        fixed,
        bull: ["bull", "heat"].includes(c.market.state),
        visible,
        internal: ranked.length,
        top: picks.length,
        newTop: fresh.length,
        unassessed:
          sample && !data
            ? "비교 대상 부족"
            : data && count(picks) !== picks.length
              ? "비교군 밖 또는 자료 누락"
              : !sample
                ? "기간 미도래 또는 자료 공백"
                : null,
        assessed: count(picks),
        hits: data && count(picks) === picks.length ? hits(picks) : null,
        firstHits: hits(fresh.map((x) => x.symbol)),
        allHits: hits(ranked),
        randomExpected: data ? (count(picks) * data.hit.length) / data.universe.length : null,
        momentum: hits(c.screen.momentum.slice(0, picks.length)),
        followers: hits(c.screen.followers.slice(0, picks.length).map((x) => x.symbol)),
        selected: chosen.length,
        userGroup: net(chosen),
        topNet: net(picks),
        allNet: net(ranked),
      });
      if (data)
        for (const symbol of data.hit)
          if (!picks.includes(symbol))
            misses.push({
              id: c.id,
              arm,
              symbol,
              reason: ranked.includes(symbol) ? "상단 제외" : "후보 미발굴",
            });
      for (const x of shown) seen.add(arm + x.symbol);
    }
    if (c.comparison) pairs.push({ day: c.day, paired: c.paired, ...c.comparison });

    const f = windowAfter(raw, first, 21);
    const subsequent = f.length === 21 && f[0].open > 0 ? f.map((x) => x.close / f[0].open - 1) : null;
    risk.push({
      id: c.id,
      day: c.day,
      state: c.market.state,
      alert: ["fragile", "defense"].includes(c.market.state),
      fromNextOpen: subsequent?.at(-1) ?? null,
      low: subsequent ? Math.min(...subsequent) : null,
      incidents: c.incidents.map((x) => ({ key: x.key, state: x.state, price: x.price })),
    });
  }
  const alerts = [];
  let previous = false,
    last = -100;
  for (const x of risk) {
    const i = sessions.indexOf(x.day);
    if (x.alert && !previous && i - last >= 21) {
      last = i;
      alerts.push({
        ...x,
        drop: x.low == null ? null : x.low <= -0.05,
        opportunity: x.low == null ? null : x.low > -0.03 && x.fromNextOpen >= 0.03,
      });
    }
    previous = x.alert;
  }
  const outcomes = db
    .all(
      "SELECT release,arm,symbol,horizon,status,body FROM swing_marks WHERE status!='waiting' ORDER BY release,arm,horizon",
    )
    .map(({ body, ...row }) => ({ ...row, ...JSON.parse(body) }));
  return { records, misses, pairs, risk, alerts, outcomes };
}
