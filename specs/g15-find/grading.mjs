import { randomInt, randomUUID } from "node:crypto";
import { permitted } from "../../discovery/hybrid/documents.mjs";
import { ticker } from "../../discovery/hybrid/market/prices.mjs";
import { indexClaims, resolveKey } from "../../discovery/hybrid/market/verification.mjs";
import { symbolOf } from "./protocol.mjs";

// Only explicit evidence keys can link a quote. A URL by itself is not a link.
export function blind(pairs) {
  const sheets = new Map(),
    key = {};
  for (const { event, weak, known, first, replies, effort, paths } of pairs) {
    for (const [arm, reply] of Object.entries(replies)) {
      const claims = indexClaims({ event, rounds: [first, reply], cutoff: reply.receipt.at });
      for (const idea of reply.answer.ideas) {
        const symbol = symbolOf(idea.symbol);
        if (!ticker(symbol) || known.includes(symbol)) continue;
        const links = new Set(idea.evidence.map((k) => resolveKey(claims, k, 2)).filter(Boolean));
        const citations = [...links].map(({ url, locator, quote }) => ({ url, locator, quote }));
        const { product, surprise, capture } = idea;
        const row = {
          event: { day: event.day, fact: event.event, url: event.url },
          symbol,
          product,
          surprise,
          capture,
          citations,
        };
        const signature = JSON.stringify([effort, event.id, row]);
        let id = sheets.get(signature)?.id;
        if (!id) {
          id = randomUUID();
          sheets.set(signature, { id, ...row });
          key[id] = {
            effort,
            event: event.id,
            weak,
            outsidePaths: !paths.has(symbol),
            arms: [],
            permitted: citations.map((c) => permitted(c.url)),
          };
        }
        if (!key[id].arms.includes(arm)) key[id].arms.push(arm);
      }
    }
  }
  const sheet = [...sheets.values()];
  for (let i = sheet.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [sheet[i], sheet[j]] = [sheet[j], sheet[i]];
  }
  return { sheet, key };
}

// One grade per citation, in sheet order. Empty citations require [] and score zero.
// An eligibility exclusion must be made blind, before opening the key.
export function validate(sheet, grades) {
  if (!Array.isArray(grades) || grades.length !== sheet.length) return null;
  const map = new Map(grades.map((g) => [g?.id, g]));
  for (const row of sheet) {
    const g = map.get(row.id);
    if (!g) return null;
    if (g.exclude !== undefined) {
      if (!["known", "not-listed"].includes(g.exclude) || !g.reason?.trim()) return null;
    } else if (
      !Array.isArray(g.grades) ||
      g.grades.length !== row.citations.length ||
      !g.grades.every((n) => [1, 2, 3, "missing", "unavailable"].includes(n))
    )
      return null;
  }
  return map;
}
export function tally(sheet, key, grades, summary) {
  const qualified = new Set(),
    outside = new Set();
  function counts(arm, weak) {
    const novel = new Set();
    const best = new Map(),
      events = new Set(),
      active = new Set();
    let missing = 0,
      unavailable = 0,
      citations = 0,
      noCitation = 0,
      excluded = 0;
    for (const row of sheet) {
      const info = key[row.id];
      if (!info.arms.includes(arm) || info.weak !== weak) continue;
      const g = grades.get(row.id);
      if (g.exclude) {
        excluded++;
        continue;
      }
      active.add(info.event);
      if (!g.grades.length) noCitation++;
      const level = Math.max(0, ...g.grades.filter(Number.isInteger));
      best.set(row.symbol, Math.max(level, best.get(row.symbol) ?? 0));
      if (level >= 2) {
        events.add(info.event);
        if (info.outsidePaths) novel.add(row.symbol);
        if (!weak) {
          qualified.add(row.symbol);
          if (info.outsidePaths) outside.add(row.symbol);
        }
      }
      for (const n of g.grades) {
        citations++;
        if (n === "missing") missing++;
        if (n === "unavailable") unavailable++;
      }
    }
    const stages = [0, 1, 2, 3].map((n) => [...best.values()].filter((v) => v === n).length);
    return {
      stages,
      qualified: stages[2] + stages[3],
      outsidePaths: novel.size,
      events: events.size,
      abstained: (weak ? summary.weak : summary.main) - active.size,
      noCitation,
      missing,
      unavailable,
      citations,
      excluded,
    };
  }
  const A = counts("A", false),
    B = counts("B", false);
  const hold = summary.main < 2 || 2 * (A.unavailable + B.unavailable) > A.citations + B.citations;
  const decision = hold
    ? "판단 보류"
    : B.qualified <= A.qualified
      ? "이 질문은 폐기"
      : B.qualified >= 2 && B.events >= 2 && B.missing <= A.missing
        ? "다음 표본으로 진행"
        : "판단 보류";
  return {
    discovery: { A, B },
    weak: { A: counts("A", true), B: counts("B", true) },
    decision,
    qualified: qualified.size,
    outsidePaths: outside.size,
    tokensPerCompany: qualified.size && !summary.unknown ? summary.tokens / qualified.size : null,
  };
}

// Each effort pays for its entire run. A firm reaching level 2 in both arms counts once.
export function compare(sheet, { key, events }, grades, summaries) {
  const runs = {};
  for (const name of Object.keys(events)) {
    const rows = sheet.filter((x) => key[x.id].effort === name);
    runs[name] = tally(rows, key, grades, summaries[name]);
  }
  function byUrl(name, url) {
    return events[name]
      .filter((e) => e.url === url)
      .map(({ id, weak, complete }) => {
        if (!complete) return { id, weak, complete };
        const rows = sheet.filter((x) => key[x.id].effort === name && key[x.id].event === id);
        const counts = tally(rows, key, grades, { main: +!weak, weak: +weak, unknown: 1 });
        return { id, weak, complete, ...(weak ? counts.weak : counts.discovery) };
      });
  }
  const common = [...new Set(events.low.map((x) => x.url))].filter((url) =>
    events.high?.some((x) => x.url === url),
  );
  return { runs, common: common.map((url) => ({ url, low: byUrl("low", url), high: byUrl("high", url) })) };
}
