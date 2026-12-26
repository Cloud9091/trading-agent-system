import { universe } from "../../../radar/prices.mjs";
import { blocked } from "../experts/analysis.mjs";
import { settings } from "../experts/db.mjs";
import { ticker } from "../market/prices.mjs";
import { hash } from "../store.mjs";
import { mean, technical } from "./regime.mjs";
import { universeNames } from "./tape.mjs";

export const caseKey = (x) => hash([x.symbol, x.driver, x.cycle]);
export const closed = (x) => ["expired", "rejected"].includes(x.status);
export function memory(db, arm, cut) {
  const rows = db.all(
    "SELECT body FROM (SELECT body,issued,row_number() OVER (PARTITION BY caseid ORDER BY issued DESC,rowid DESC) k FROM swing_revisions WHERE arm=? AND issued<=?) WHERE k=1 ORDER BY issued DESC",
    arm,
    cut,
  );
  return rows.map((x) => JSON.parse(x.body));
}
export function readLatest(db, cut = "9999") {
  const row = db.get(
    "SELECT body FROM swing_runs WHERE issued<=? ORDER BY issued DESC,rowid DESC LIMIT 1",
    cut,
  );
  return row && JSON.parse(row.body);
}
export function screen(db, day) {
  const m = technical(db, "SPY", day),
    quotes = new Map();
  for (const x of universeNames) {
    const a = technical(db, x, day);
    if (a?.d63 != null && a.volume != null) quotes.set(x, a);
  }
  const rows = [];
  if (m?.d21 != null)
    for (const g of universe) {
      const members = g.members.filter((x) => quotes.has(x));
      if (members.length < 3) continue;
      const ordered = members.sort((a, b) => quotes.get(b).d21 - quotes.get(a).d21);
      for (const symbol of ordered.slice(1)) {
        const x = quotes.get(symbol),
          peers = ordered.filter((s) => s !== symbol).map((s) => quotes.get(s));
        const p21 = mean(peers.map((a) => a.d21)),
          p5 = mean(peers.map((a) => a.d5));
        if (p21 <= m.d21 || x.d21 >= p21) continue;
        const clip = (n) => Math.max(-1, Math.min(1, n));
        const score =
          1.2 * clip((p21 - m.d21) / 0.09) +
          1 -
          Math.min(2, Math.abs(p21 - x.d21 - 0.06) / 0.09) +
          0.8 * clip((x.d5 - p5) / 0.06) +
          0.5 * clip(x.volume - 1);
        rows.push({
          symbol,
          group: g.name,
          leader: ordered[0],
          score,
          gap: x.d21 - p21,
          peer: p21,
          relative: x.d5 - p5,
          ...x,
        });
      }
    }
  const distinct = [];
  for (const x of rows.sort((a, b) => b.score - a.score || a.symbol.localeCompare(b.symbol))) {
    if (
      distinct.some((y) => x.symbol === y.symbol) ||
      distinct.filter((y) => x.group === y.group).length >= 2
    )
      continue;
    distinct.push(x);
  }
  const pool = [...quotes.keys()].sort();
  return {
    day,
    pool,
    coverage: pool.length,
    total: universeNames.length,
    followers: distinct.slice(0, 10),
    momentum: [...pool].sort((a, b) => quotes.get(b).d63 - quotes.get(a).d63).slice(0, 10),
    strong: new Set(
      [...pool].sort((a, b) => quotes.get(b).d21 - quotes.get(a).d21).slice(0, Math.floor(pool.length / 5)),
    ),
  };
}
export function rank(db, ideas, sources, day, arm = "I", config = settings(), strong = []) {
  const byId = new Map(sources.map((x) => [x.id, x]));
  const spy = technical(db, "SPY", day),
    seen = new Set(),
    out = [];
  for (const [i, x] of ideas.entries()) {
    if (!ticker(x.symbol) || !x.driver.trim() || !x.cycle.trim() || !x.company.trim() || seen.has(caseKey(x)))
      continue;
    if (arm === "I" && blocked(x, config)) continue;
    const refs = [...new Set(x.reasons)].filter((k) => byId.has(k) && (arm !== "I" || /^N\d+$/.test(k)));
    if (!refs.length) continue;
    seen.add(caseKey(x));
    const data = technical(db, x.symbol, day);
    const leader = ticker(x.leader) && x.leader !== x.symbol ? technical(db, x.leader, day) : null;
    const base = leader || spy;
    const gap = data?.d21 != null && base?.d21 != null ? data.d21 - base.d21 : null;
    const verified = refs.some((k) => byId.get(k).proof?.status === "match");
    const concrete = [x.mechanism, x.whyNow, x.whyBehind, x.catalyst, x.invalidate, x.alternative].filter(
      (v) => v.trim() && !/^(미확인|없음|자료 부족|모름)[. ]*$/.test(v.trim()),
    ).length;
    const extended = new Set(strong).has(x.symbol);
    const original = x.route === "return" || x.status === "strengthened";
    const hints = [
      concrete >= 5 && "전파 경로와 반증",
      verified && "원문 구절 대조",
      gap != null && gap < 0 && "비교 대상 대비 소외",
      data?.volume > 1.1 && "최근 거래대금 증가",
      data?.d5 > 0 && gap < 0 && "단기 반전",
      x.status === "strengthened" && "새 근거로 강화",
    ].filter(Boolean);
    const score =
      concrete +
      hints.length +
      Math.max(0, 1 - i / 10) -
      (x.status === "weakened" ? 2 : 0) -
      (extended && !original ? 2 : 0);
    if (extended) hints.push(original ? "기존 강세 이후 새 근거" : "이미 강한 종목 · 선반영 주의");
    out.push({
      ...x,
      reasons: refs,
      identity: caseKey(x),
      score,
      hints,
      data,
      gap,
      relativeTo: leader ? x.leader : "SPY",
      verified,
      eligible:
        !closed(x) &&
        x.status !== "weakened" &&
        Boolean(x.mechanism.trim() && x.whyNow.trim() && x.catalyst.trim() && x.invalidate.trim()),
    });
  }
  const sorted = out.sort((a, b) => b.score - a.score || a.identity.localeCompare(b.identity));
  const top = [];
  for (const x of sorted) {
    x.omission = closed(x)
      ? "가설 종료"
      : !x.eligible
        ? "약화 또는 검증 질문 보완"
        : top.some((y) => y.symbol === x.symbol || (y.cycle === x.cycle && y.theme === x.theme))
          ? "같은 기업·사건의 대안"
          : top.length >= 3
            ? "상단 세 자리 이후"
            : "";
    if (!x.omission) top.push(x);
  }
  const withdrawals = sorted.filter((x) => closed(x) || x.status === "weakened");
  const keep = new Set([...top, ...withdrawals]);
  for (const x of sorted) if (keep.size < 10) keep.add(x);
  const next = sorted.find((x) => x.omission === "상단 세 자리 이후");
  if (next && top.length) {
    const final = top.at(-1);
    const edge = final.hints.filter((k) => !next.hints.includes(k));
    next.omission = `${final.symbol} 우선 · ${edge.join(" · ") || "조사에서 평가한 기회 순서"}`;
  }
  return { all: sorted.filter((x) => keep.has(x)), top: top.map((x) => x.identity), withdrawals };
}
export function combine(independent, extra) {
  const rows = new Map(independent.map((x) => [caseKey(x), x]));
  for (const x of extra) {
    const id = caseKey(x),
      old = rows.get(id);
    const expert = x.reasons.some((k) => /^E\d+$/.test(k));
    if (expert || !old)
      rows.set(id, {
        ...x,
        reasons: [...new Set([...(old?.reasons || []), ...x.reasons])],
        contribution: !expert ? "추가 해석" : old ? "전문가로 판단 변경" : "전문가 신규 단서",
      });
  }
  return [...rows.values()];
}
export function comparison(a, b) {
  const key = caseKey;
  const left = new Set(a.map(key)),
    right = new Set(b.map(key));
  const summary = (x) => ({
    symbol: x.symbol,
    driver: x.driver,
    expert: x.reasons.some((k) => k.startsWith("E")),
  });
  return {
    common: a.filter((x) => right.has(key(x))).map(summary),
    onlyI: a.filter((x) => !right.has(key(x))).map(summary),
    onlyP: b.filter((x) => !left.has(key(x))).map(summary),
  };
}
