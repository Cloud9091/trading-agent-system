import { existsSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { sessions } from "../../development-g16/discovery/daily/schedule.mjs";
import { reference } from "./g13.mjs";
export const home = new URL("../../development-g16/evaluation/g16/", import.meta.url);
const operating = new URL("../../evaluation/g13/watch.sqlite", import.meta.url);
export const lanes = {
  explore: "백지 탐색",
  story: "내러티브 추적",
  market: "시장 역추적",
  again: "백지 재탐색",
};
export const ids = { explore: "A", story: "B", market: "C", again: "A′" };
export const unique = (xs) => [...new Set(xs)];
export const symbols = (xs) => unique(xs.map((x) => x.symbol));
const pick = (x, fields) => Object.fromEntries(fields.split(" ").map((k) => [k, x?.[k]]));
const ticker = (s) => /^[A-Z]{1,5}(-[A-Z])?$/.test(s);
const korea = (d) => new Date(d).toLocaleString("sv-SE", { timeZone: "Asia/Seoul" });
const start = (day) => Date.parse(day + "T07:30:00+09:00") + 86400000;
export function schedule(lines, now, dates = sessions) {
  return dates.map((day) => {
    const item = lines.findLast((x) => x.session === day && !x.rehearsal);
    const elapsed = now - start(day);
    const state =
      item?.state === "완료"
        ? "완료"
        : item?.state === "실패"
          ? "실패"
          : item
            ? "건너뜀"
            : elapsed < 0
              ? "예정"
              : elapsed < 13.5 * 3600000
                ? "결과 대기"
                : "기록 없음";
    return { day, state, round: item?.round, version: item?.code?.slice(0, 7), edited: !!item?.edited };
  });
}
function readRound(db, round, session, local) {
  const { body, at } = db.prepare("select body,at from briefs where round=?").get(round);
  const b = JSON.parse(body);
  const rows = db
    .prepare(
      "SELECT lane,symbol,at,body,facts,controls FROM leads WHERE round=? AND json_extract(body,'$.role')='candidate' ORDER BY id",
    )
    .all(round);
  const observed = JSON.parse(
    db.prepare("select body from observations where round=?").get(round)?.body ?? "null",
  );
  const calls = db
    .prepare(
      "select lane, status='ok' ok, json_extract(receipt,'$.usage.input_tokens')+json_extract(receipt,'$.usage.output_tokens') total from calls where round=?",
    )
    .all(round);
  const active = Object.keys(lanes).filter((l) => calls.some((c) => c.lane === l && c.ok));
  const evidence = b.evidence.map((e) => ({
    id: e.id,
    label: e.label === "원문 일치" ? e.label : e.label === "추론" ? e.label : "미대조",
    url: e.url,
  }));
  const leads = rows
    .filter((x) => ticker(x.symbol))
    .map((x) => {
      const f = JSON.parse(x.facts),
        idea = JSON.parse(x.body);
      const move = observed?.clues;
      const origin =
        move && x.lane === "market"
          ? [...move.alone, ...move.apart, ...move.groups.flatMap((g) => [...g.moved, ...g.quiet])].some(
              (y) => y.symbol === x.symbol,
            )
            ? "직접 제시"
            : move.groups.some((g) => g.all.includes(x.symbol))
              ? "관측 집단 내 확장"
              : "관측 목록 밖 확장"
          : null;
      return {
        lane: x.lane,
        symbol: x.symbol,
        at: x.at,
        origin,
        ...pick(idea, "path product horizon shift catalyst invalid"),
        link: idea.link,
        prior: pick(f, "day d21 d63"),
        controls: JSON.parse(x.controls)
          .map((z) => z.symbol)
          .filter(ticker),
      };
    });
  const selected = b.briefs.map((x) => ({
    ...pick(
      x,
      "symbol title horizon change whyCompany whyNow whyNotYet news counter risks reply invalid nextDay nextCheck",
    ),
    rivals:
      b.dossiers
        .find((d) => d.symbol === x.symbol)
        ?.report.rivals.map((r) => pick(r, "symbol company why")) ?? [],
  }));
  const day = session?.day ?? round.slice(0, 10);
  const id = session?.rehearsal
    ? "rehearsal-" + session.day
    : (session?.day ?? "check-" + round.replace(/\D/g, "").slice(0, 17));
  const gaps = !!(
    b.gaps?.length ||
    b.failed ||
    ["explore", "story", "market", "again", "write:base"].some(
      (l) => !calls.some((x) => x.lane === l && x.ok),
    )
  );
  let ref;
  try {
    ref = reference(operating, day, round);
  } catch {
    ref = undefined;
  }
  return {
    id,
    day,
    round,
    at,
    official: !!session && !session.rehearsal,
    rehearsal: !!session?.rehearsal,
    active,
    ref,
    partial: gaps,
    failed: !!b.failed,
    leads,
    selected,
    evidence,
    priceDay: observed?.day ?? leads.find((x) => x.prior.day)?.prior.day,
    market: pick(observed, "asked measured priced"),
    awake: observed?.awake?.map((x) => pick(x, "symbol since d5")) ?? [],
    studied: symbols(b.dossiers),
    extra: symbols(b.dossiers.filter((d) => d.extra)),
    base: b.base && { symbols: symbols(b.base.briefs), view: b.base.view, shift: b.base.shift },
    // Only the introduction step reads this. The page never shows it.
    about: [...selected, ...(b.watching ?? [])]
      .filter((x) => ticker(x.symbol))
      .map((x) => {
        const d = b.dossiers.find((y) => y.symbol === x.symbol);
        return {
          symbol: x.symbol,
          company: d?.facts?.[x.symbol]?.name,
          ...pick(x, "title change whyNow note"),
          ...pick(d?.report, "thesis payer"),
          against: d?.against?.counter ?? x.counter,
        };
      }),
    // Only the selection summary reads this.
    steps: [
      ...selected.map((x) => ({ symbol: x.symbol, result: "소개", outcome: x.title + " " + x.change })),
      ...(b.watching ?? []).map((x) => ({ symbol: x.symbol, result: "관찰", outcome: x.note })),
      ...b.held.map((x) => ({ symbol: x.symbol, result: "보류", outcome: x.why })),
    ].flatMap((x) => {
      const picked = b.chosen?.picks?.find((y) => y.symbol === x.symbol)?.why;
      const company = b.dossiers.find((y) => y.symbol === x.symbol)?.facts?.[x.symbol]?.name;
      return ticker(x.symbol) && picked ? [{ ...x, company, picked }] : [];
    }),
    watching: (b.watching ?? []).map((x) => pick(x, "symbol note")),
    held: b.held.map((x) => pick(x, "symbol why")),
    dropped: (b.chosen?.others ?? []).map((x) => pick(x, "symbol why")),
    causes: (b.context?.moves ?? []).map((x) => pick(x, "clues what spreads next")),
    ...pick(b, "view shift empty"),
    ...(local ? { cost: calls.reduce((s, x) => s + (x.total || 0), 0) } : {}),
  };
}
export function rehearsals(log, available) {
  const items = new Map();
  for (const x of log) {
    if (x.rehearsal !== true || x.state !== "완료" || !available.includes(x.round)) continue;
    if (!/^\d{4}-\d\d-\d\d$/.test(x.session) || !Number.isFinite(Date.parse(x.round))) continue;
    items.set(x.session, { day: x.session, round: x.round, rehearsal: true });
  }
  return [...items.values()].sort((a, b) => a.round.localeCompare(b.round));
}
export function readG16({ now = Date.now(), local = false } = {}) {
  const path = new URL("trial.jsonl", home);
  const log = existsSync(path)
    ? readFileSync(path, "utf8")
        .split(/\r?\n/)
        .filter(Boolean)
        .map((x) => JSON.parse(x))
    : [];
  const days = schedule(log, now);
  const db = new DatabaseSync(new URL("daily.sqlite", home), { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout=5000; BEGIN");
    const available = db
      .prepare("select round from briefs order by round")
      .all()
      .map((x) => x.round);
    // Only the original four manual checks and successful scheduled runs are public.
    const checks = ["08:20:49.684", "08:47:20.027", "10:50:14.738", "12:01:51.294"].map(
      (x) => "2026-12-28T" + x + "Z",
    );
    const rounds = checks.filter((r) => available.includes(r)).map((r) => readRound(db, r, null, local));
    for (const item of rehearsals(log, available)) {
      const r = readRound(db, item.round, item, local);
      if (!r.failed) rounds.push(r);
    }
    for (const item of days) {
      if (item.state !== "완료") continue;
      if (!available.includes(item.round)) {
        item.state = "자료 대기";
        continue;
      }
      const r = readRound(db, item.round, item, local);
      if (r.failed) {
        item.state = "실패";
        continue;
      }
      if (r.partial) item.state = "부분 완료";
      rounds.push(r);
    }
    if (!rounds.length) throw Error("empty research archive");
    return { days, rounds, latest: rounds.at(-1).at };
  } finally {
    db.close();
  }
}
export function counts(r, history = []) {
  const prior = new Set(
    history.flatMap((x) => x.leads.filter((y) => y.lane !== "again").map((y) => y.symbol)),
  );
  return r.active.map((k) => {
    const mine = symbols(r.leads.filter((x) => x.lane === k));
    const others = symbols(r.leads.filter((x) => x.lane !== k && x.lane !== "again"));
    return {
      key: k,
      mine,
      newcomers: mine.filter((x) => !prior.has(x)),
      only: mine.filter((x) => !others.includes(x)),
      studied: k === "again" ? [] : mine.filter((s) => r.studied.includes(s)),
      selected: k === "again" ? [] : mine.filter((s) => r.selected.some((x) => x.symbol === s)),
    };
  });
}
export { korea };
