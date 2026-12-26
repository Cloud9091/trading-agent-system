import { readFileSync } from "node:fs";
import { client } from "../market/live.mjs";
import { latest, track } from "../market/track.mjs";
import { budget } from "../ops/plan.mjs";
import { selection } from "../runtime/config.mjs";
import { hash } from "../store.mjs";
import { feedback, grade } from "./grade.mjs";
import { observed } from "./inputs.mjs";
import { augment, investigate, publishIndependent } from "./pipeline.mjs";
import { memory, readLatest } from "./rank.mjs";
import { refresh, session, settled } from "./tape.mjs";
import { materialize } from "./view.mjs";

export function slots(now, { until = "2028-12-31", research = true } = {}) {
  const { day, minute, end } = session(now);
  const weekend = new Date(day).getUTCDay();
  if (end === null) return [];
  const out = [];
  if (end && minute >= end + 25) out.push(["mark", day]);
  if (!research || day > until) return out;
  if (end && minute >= 495 && minute < end) out.push(["online", day]);
  if (end && minute >= end + 45 && minute < end + 150) out.push(["follow", day]);
  if (weekend === 6 && minute >= 360) out.push(["compare", day]);
  const step = end && minute >= 480 && minute <= end + 60 ? 15 : 240;
  out.push(["watch", `${day}-${Math.floor(minute / step)}-${step}`]);
  return out;
}
export function snapshot(db, now, raw = observed(now)) {
  const last = readLatest(db);
  const symbols = new Set(
    [...(last?.arms.I.all || []), ...(last?.screen.followers || [])].map((x) => x.symbol),
  );
  const matches = [...symbols].filter(
    (s) =>
      s.length >= 2 &&
      raw.claims.some(
        (c) => !c.withdrawn && new RegExp(`(?:^|[^A-Z])${s.replace(".", "\\.")}(?![A-Z])`).test(c.text),
      ),
  );
  const age = (Date.parse(now) - Date.parse(raw.observed)) / 60000;
  const { minute, end } = session(now);
  const stale =
    raw.gap ||
    (age > (end && minute >= 480 && minute <= end + 60 ? 30 : 260)
      ? `속보 관측 지연 · 마지막 확인 ${raw.observed}`
      : "");
  const data = { matches, claimCount: raw.claims.length, observed: raw.observed, news: raw.news, stale };
  db.run("INSERT OR IGNORE INTO swing_pulses VALUES(?,?,?)", hash(data), now, JSON.stringify(data));
  return data;
}
export function nextFocus(db, cut) {
  const old = readLatest(db, cut);
  const active = memory(db, "I", cut).filter((x) => !["rejected", "expired"].includes(x.status));
  const due = active
    .filter((x) => x.checkDay && x.checkDay <= session(cut).day)
    .sort((a, b) => a.checkDay.localeCompare(b.checkDay));
  const f = due[0] || active.find((x) => !x.verified) || active[0];
  const fresh = old?.screen.followers.find((x) => !active.some((y) => x.symbol === y.symbol));
  if (fresh && !due.length && (!f || (old?.kind === "market" && old.arms.I.all.length < 2)))
    return {
      symbol: fresh.symbol,
      leader: fresh.leader,
      question: "선두와 실제 고객·제품 관계 및 다음 계기가 있는지 반례까지 확인한다.",
    };
  return (
    f && {
      symbol: f.symbol,
      driver: f.driver,
      cycle: f.cycle,
      question: f.uncertainty,
      catalyst: f.catalyst,
      invalidate: f.invalidate,
    }
  );
}
export function ingest(db, file) {
  const rows = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(rows)) throw Error("기록 배열 필요");
  return db.tx(() => {
    let n = 0;
    for (const r of rows) {
      if (typeof r.note !== "string" || !/^\d{4}-\d\d-\d\dT.*Z$/.test(r.at)) throw Error("잘못된 개인 기록");
      if (
        db.get(
          "SELECT 1 FROM swing_feedback WHERE release=? AND at=? AND symbol=? AND action=?",
          r.id,
          r.at,
          r.symbol,
          r.action,
        )
      )
        continue;
      feedback(db, r.id, r.symbol, r.action, r.note, r.price, r.at);
      n++;
    }
    return n;
  });
}
export async function task(db, kind, cut, options = {}) {
  let card = readLatest(db),
    status = "",
    pulse;
  const observe = options.observe ?? observed,
    write = options.write ?? materialize;
  const now = options.clock || (() => new Date().toISOString());
  const today = session(cut).day;
  if (kind === "mark") {
    const symbols = db
      .all("SELECT DISTINCT symbol FROM swing_marks WHERE status!='done'")
      .map((x) => x.symbol);
    const empty = db.get(
      "SELECT 1 FROM swing_runs r, json_each(r.body,'$.arms') a WHERE json_array_length(a.value,'$.all')=0 AND NOT EXISTS (SELECT 1 FROM swing_cohorts WHERE release=r.id AND arm=a.key) LIMIT 1",
    );
    if (!symbols.length && !empty) return { state: "관찰 만기 없음" };
    await refresh(db, cut, symbols, true, options.load);
    grade(db, cut);
  } else if (kind === "online" || kind === "follow") {
    const rep = kind === "online" ? "market" : "search";
    const prev = db
      .all("SELECT body FROM swing_runs ORDER BY cut DESC LIMIT 6")
      .map((x) => JSON.parse(x.body))
      .find((x) => x.kind === rep && session(x.cut).day === today);
    if (prev) {
      if (rep === "market" && !prev.arms.S && card?.id === prev.id && prev.cut === cut) {
        card = prev;
      } else {
        write(db, prev.comparisonStatus || "기존 발행 재사용");
        return { state: "이미 발행", id: prev.id };
      }
    } else {
      const focus = kind === "follow" ? nextFocus(db, cut) : null;
      if (kind === "follow" && !focus) return { state: "후속 질문 없음" };
      if (!settled(cut)) return { state: "달력 범위 밖" };
      const reserved = db.get(
        "SELECT s.* FROM swing_calls s JOIN calls a ON a.id=s.id WHERE s.cut=? AND a.kind=? AND json_extract(s.body,'$.receipt.experiment')=?",
        cut,
        rep,
        selection().experiment,
      );
      let result;
      if (reserved) result = JSON.parse(reserved.body);
      else {
        if (budget(db, cut).hold) return { state: "예산 또는 정산 대기" };
        await refresh(db, cut, [], true, options.load);
        result = await investigate(db, cut, { ...options, focus });
      }
      card = await publishIndependent(db, cut, result, {
        online: true,
        kind: rep,
        clock: now,
        load: options.load,
        verified: options.verified,
      });
      write(db, "독립 발행");
    }
  } else if (kind === "import") ingest(db, options.file);
  if (!card && kind !== "watch") return { state: "최초 브리핑 대기" };
  try {
    const at = now();
    pulse = snapshot(db, at, observe(at));
  } catch {
    pulse = { news: [], claimCount: 0, matches: [], stale: "기존 속보와 전문가 자료를 읽지 못함" };
  }
  if (kind === "watch" && pulse.stale) {
    try {
      const old = latest(db),
        record = old?.cut === cut ? old : await track(db, await client(), cut);
      pulse = {
        ...pulse,
        observed: record.cut,
        news: record.risks.slice(0, 8).map(({ title, url, available }) => ({ title, url, available })),
        stale: record.gaps.filter((x) => x !== "일일 브리핑 미수집").join(" · "),
      };
      db.run("INSERT OR IGNORE INTO swing_pulses VALUES(?,?,?)", hash(pulse), cut, JSON.stringify(pulse));
    } catch {
      pulse.stale = "속보 갱신 실패 · 이전 판단 유지";
    }
  }
  if (!card) return { state: "최초 브리핑 대기", observed: pulse.observed };
  if (["online", "compare"].includes(kind)) {
    try {
      const paired = kind === "compare";
      const input = observe(paired ? cut : card.cut);
      if (paired && cut !== card.cut) {
        // A weekly pair is a separate measurement. No revision of the original market release.
        const id = hash(["pair", cut, selection().experiment]);
        const existing = db.get("SELECT body FROM swing_pairs WHERE id=?", id);
        if (existing) status = "이미 비교 완료";
        else if (!input.claims.length || budget(db, now()).hold) status = "비교 자료 또는 예산 대기";
        else {
          const { weeklyPair, storePair } = await import("./pairs.mjs");
          const pair = await weeklyPair(db, cut, card, input, options);
          storePair(db, id, pair);
          status = "동일 입력 비교 완료";
        }
      } else {
        card = await augment(db, card, { ...options, input, paired });
        status = card.comparisonStatus;
      }
    } catch (err) {
      status = /budget|unsettled/.test(err.message) ? "사용량 또는 정산 대기" : "비교 중단 · 독립 발행 유지";
    }
  } else status = card.comparisonStatus || budget(db, now()).hold || "독립 발행";
  write(db, status, pulse);
  return {
    id: card.id,
    state: status,
    provider: card.receipt.provider,
    shown: card.arms.I.top.length,
    refs: card.sources.length,
    claims: pulse.claimCount,
  };
}
export async function tick(db, cut, config = {}, work = task) {
  const results = [];
  for (const [kind, key] of slots(cut, config)) {
    const id = `${kind}-${key}`;
    const job = db.tx(() => {
      const old = db.get("SELECT * FROM swing_slots WHERE id=?", id);
      if (
        old?.done === "ok" ||
        (old?.done?.startsWith("failed") && Date.parse(cut) - Number(old.done.slice(6)) < 900000) ||
        (old?.done?.startsWith("running") && Date.parse(cut) - Number(old.done.slice(7)) < 900000)
      )
        return;
      db.run(
        "INSERT OR REPLACE INTO swing_slots VALUES(?,?,?)",
        id,
        old?.cut || cut,
        `running${Date.parse(cut)}`,
      );
      return old?.cut || cut;
    });
    if (!job) continue;
    try {
      const out = await work(db, kind, job);
      db.run("UPDATE swing_slots SET done='ok' WHERE id=?", id);
      results.push({ kind, ...out });
    } catch (e) {
      db.run("UPDATE swing_slots SET done=? WHERE id=?", `failed${Date.parse(cut)}`, id);
      results.push({ kind, error: /budget|unsettled/.test(e.message) ? "사용량 확인" : "처리 실패" });
    }
  }
  return results;
}
