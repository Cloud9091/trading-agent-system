import { z } from "zod";
import { et, unique } from "./prices.mjs";

const date = (x) => (z.iso.date().safeParse(x).success ? x : "");
const eastern = (t) => et(t).slice(0, 10);
const due = (x, t) => (x.time ? Date.parse(x.time) <= Date.parse(t) : x.day && x.day <= eastern(t));
export function samePublisher(a, b) {
  try {
    const u = new URL(a),
      v = new URL(b);
    return u.protocol === "https:" && u.origin === v.origin;
  } catch {
    return false;
  }
}

export function rankCalendar(rows, cut, risks = []) {
  const day = eastern(cut);
  return rows
    .map((x, i) => {
      const waiting = due(x, cut);
      const check = Boolean(x.checkDay && x.checkDay <= day);
      const hours = (Date.parse(x.time || x.day) - Date.parse(cut)) / 3600000;
      const hot = risks.some((r) => r.topic && r.topic === x.topic);
      const tier = waiting || check || hot || hours <= 24 ? 0 : hours <= 168 || x.changed ? 1 : 2;
      const reason = waiting
        ? "예정 시각 경과"
        : check
          ? "조회일 도래"
          : hot
            ? "관련 위험 신호"
            : hours <= 24
              ? "하루 이내"
              : x.changed
                ? "일정 변경"
                : x.why;
      return {
        ...x,
        status: waiting
          ? "발표 확인 대기"
          : x.state === "postponed"
            ? "연기"
            : !x.day || x.state === "tentative"
              ? "일정 미정"
              : "예정",
        tier,
        reason,
        previousRank: x.rank ?? null,
        order: i,
      };
    })
    .sort((a, b) => a.tier - b.tier || a.order - b.order)
    .map(({ order, ...x }, i) => ({ ...x, rank: i + 1 }));
}
export function calendarAt(prev, rows, news, cut, frozen) {
  const before = new Map((prev?.calendar ?? []).map((x) => [x.key, x]));
  const retired = new Set([...(prev?.retired ?? []), ...(prev?.reviews ?? []).map((x) => x.key)]);
  const upcoming = new Map(),
    reviews = [];
  for (const item of rows.slice(0, 10)) {
    const old = before.get(item.key);
    if (!item.key || upcoming.has(item.key) || retired.has(item.key)) continue;
    let time = z.iso.datetime({ offset: true }).safeParse(item.time).success ? item.time : "";
    let day = time ? eastern(time) : date(item.day);
    const state = item.state ?? "scheduled";
    if (state === "postponed" && old && day === old.day && time === old.time) {
      day = "";
      time = "";
    }
    const changed =
      !!old &&
      (old.day !== day ||
        (Date.parse(old.time) !== Date.parse(time) && !!(old.time || time)) ||
        state !== (old.state ?? "scheduled"));
    const verified = item.proof?.status === "match" && (!old || samePublisher(old.url, item.url));
    if ((changed || ["canceled", "postponed"].includes(state)) && !verified) {
      if (old)
        upcoming.set(item.key, {
          ...old,
          changed: false,
          notice: "변경 보도 · 원문 확인 대기",
          noticeUrl: item.url,
        });
      continue;
    }
    if (state === "canceled") {
      retired.add(item.key);
      reviews.push({
        key: item.key,
        title: item.title,
        actual: "공식 취소",
        url: item.url,
        symbols: [],
        date: eastern(cut),
        canceled: true,
      });
      continue;
    }
    const prior =
      old && (due(old, cut) || (old.consensus === item.consensus && old.watch === item.watch)) ? old : null;
    const tomorrow = new Date(Date.parse(eastern(cut)) + 86400000).toISOString().slice(0, 10);
    upcoming.set(item.key, {
      ...item,
      time,
      day,
      state,
      symbols: unique(item.symbols),
      rank: old?.rank,
      changed,
      was: changed ? old.time || old.day || old.window || "미정" : "",
      checkDay: date(item.checkDay) || (!day ? tomorrow : ""),
      watch: prior?.watch ?? item.watch,
      consensus: prior?.consensus ?? item.consensus,
      frozen: prior?.frozen ?? frozen,
    });
  }
  for (const x of before.values())
    if (!upcoming.has(x.key) && !retired.has(x.key)) upcoming.set(x.key, { ...x, changed: false });
  for (const n of news) {
    if (!n.eventKey || !n.actual) continue;
    const e = upcoming.get(n.eventKey),
      past = before.get(n.eventKey);
    const prior = prev?.reviews?.find((r) => r.key === n.eventKey);
    if (
      prior &&
      !prior.canceled &&
      n.revision === "correction" &&
      n.replacesUrl === prior.url &&
      samePublisher(n.url, prior.url) &&
      n.proof?.status === "match"
    ) {
      reviews.push({
        ...prior,
        actual: n.actual,
        original: prior.original ?? prior.actual,
        correctedAt: n.time || n.date,
        url: n.url,
      });
      continue;
    }
    if (!e || n.revision === "withdrawal" || n.revision === "correction") continue;
    const eligible =
      past && (n.time ? Date.parse(past.frozen) < Date.parse(n.time) : eastern(past.frozen) < n.date);
    reviews.push({
      key: e.key,
      title: e.title,
      baseline: eligible ? past.consensus : "",
      watch: eligible ? past.watch : "",
      frozen: eligible ? past.frozen : null,
      actual: n.actual,
      url: n.url,
      date: n.date,
      time: n.time,
      symbols: unique([...e.symbols, ...n.symbols]),
      moves: n.moves,
    });
    upcoming.delete(e.key);
    retired.add(e.key);
  }
  return { calendar: rankCalendar([...upcoming.values()], cut), reviews, retired: [...retired] };
}
