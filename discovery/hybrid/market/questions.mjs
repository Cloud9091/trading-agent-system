import { expandPrices, relative } from "./followers.mjs";

// The original feed has noisy ticker tags. Never convert headlines alone into independent decisions.
const supply =
  /\b(awarded|wins?|won|secured?|secures|signed|signs|enters|received?|receives)\b.{0,100}\b(contracts?|agreements?|orders?|approvals?)\b/i;
const project =
  /\b(expands?|expanding|expansion|newbuild|manufacturing|new capacity|planned|commercialization|lease agreement|to launch)\b/i;
const adoption = /\b(adopted|approved|launches?|delivers?|approval|cleared|rolls out)\b/i;
const incidental =
  /\b(lawsuit|court|legal|probe|investigation|merger|attorney|congress|president|halts?|jobs?|stock|shares|gains|returns?|dividend|investors?|repurchase|buyback|top pick|rumou?r|presses|fears|uncertainty)\b/i;
export function questions(rows, input, cut) {
  const trace = [],
    seen = [];
  const key = (s) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[0-9.,]+/g, " ")
        .match(/[a-z]{3,}/g) ?? [],
    );
  for (const row of rows) {
    const title = row.title;
    const kind = incidental.test(title)
      ? "기타·혼입 가능"
      : supply.test(title)
        ? "수주·승인 언급"
        : project.test(title)
          ? "투자·설비 계획"
          : adoption.test(title)
            ? "도입·출시 언급"
            : "추가 분류 필요";
    const cautious = /\b(up to|ceiling|potential|proposed|reportedly|talks|expects|hope|bids?)\b/i.test(
      title,
    );
    const clues = row.symbols.map((symbol) => {
      const g = input.groups.find((g) => g.group === "theme" && g.members.includes(symbol));
      const p = relative(input.prices, cut, symbol, null, g?.members);
      return { symbol, relative21: p[21].spy, relative5: p[5].spy };
    });
    const words = key(title);
    const issuer = Array.from(new Set(row.symbols)).sort().join(",");
    const day = (row.at ?? row.time ?? "").slice(0, 10);
    // Never merge distinct contracts just because the company and theme coincide.
    const first = !seen.some((v) => {
      if (input.panel && (issuer !== v.issuer || day !== v.day)) return false;
      const overlap = [...v.words].filter((w) => words.has(w)).length;
      return overlap >= 4 && overlap / Math.max(words.size, v.words.size) >= 0.7;
    });
    seen.push({ issuer, day, words });
    const query = cautious
      ? "계약 상한·계획과 확정분 구별"
      : kind === "수주·승인 언급"
        ? "실제 주문 주체·공급사·추가 발주 확인"
        : kind === "투자·설비 계획"
          ? "착공·추가 매출·선행 비용 대조"
          : "신규 채택·가격·지속성 대조";
    trace.push({ ...row, clues, kind, cautious, query, first });
  }
  const queue = trace.filter((x) => x.first && !["기타·혼입 가능", "추가 분류 필요"].includes(x.kind));
  return { trace, queue };
}

export const turn = (c) => Number.isFinite(c.relative21) && c.relative21 < 0 && c.relative5 > 0;
export const orderQuestions = (rows) =>
  rows.slice().sort((a, b) => Number(b.clues.some(turn)) - Number(a.clues.some(turn)));
export async function inspectCoverage(rows, tape, cut, load = expandPrices) {
  const initial = questions(rows, tape, cut);
  const targets = [...new Set(initial.queue.flatMap((x) => x.symbols))].slice(0, 24);
  const quotes = await load(
    tape,
    targets.map((symbol) => ({ symbol })),
    cut,
  );
  const queue = orderQuestions(questions(rows, tape, cut).queue);
  const symbols = Object.values(Object.fromEntries(queue.flatMap((x) => x.clues.map((y) => [y.symbol, y]))));
  const lag = symbols.filter((x) => Number.isFinite(x.relative21) && x.relative21 < 0);
  const counts = {
    symbols: symbols.length,
    known: symbols.filter((x) => x.relative21 !== null).length,
    lag: lag.length,
    turn: lag.filter(turn).length,
  };
  return { quotes, queue, counts };
}
