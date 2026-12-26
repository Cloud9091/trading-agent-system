import { chooseFollowup } from "../market/verification.mjs";
import { compareEvent, demandKey } from "./compare.mjs";
import { order, rankFields } from "./rotation.mjs";
import { assess } from "./swing.mjs";
export function swingNext(input) {
  const { cases, cut, previous = [], comparisons = [], graph, options } = input;
  const fields = rankFields(input);
  const compared = compareEvent(cases, comparisons, "rotation");
  const groups = compareEvent(cases, comparisons, "growth");
  const pool = cases.map((raw) => {
    const x = assess(raw, cut);
    const c = compared.get(x.link);
    const field = fields.fieldCalls.find(
      (f) => f.field === x.theme && f.root === x.origin && f.horizon === "rotation",
    );
    const ev = x.verification;
    const key = demandKey(x, c, graph.edges);
    const supported = ev?.state === "quote" || (ev?.gap?.verdict === "supported" && ev.gap.proof === "match");
    if (ev?.state === "review") x.reason = "근거 변경 · 재확인";
    if (!x.reason && !supported && (!x.evidence.some((e) => e.fact && e.quote) || ev?.state === "headline"))
      x.reason = "기업 연결 확인 대기";
    const comparison = c?.preference === "candidate" ? 1 : c?.preference === "alternative" ? -1 : 0;
    const weights = [
      +!x.reason,
      +!!field,
      +!!x.pathVersions?.length,
      x.grades[2],
      x.grades[3],
      comparison,
      +!!supported,
      x.grades[6],
      x.grades[7],
    ];
    return {
      ...x,
      comparison: c,
      growthComparison: groups.get(x.link),
      demandKey: key,
      weights,
      tie: x.opened + x.link,
      conditional: x.conditional || !supported,
      proof: ev?.state ?? x.proof,
    };
  });
  const top = [],
    ranked = [],
    alerts = [],
    ids = new Set(),
    spent = new Set();
  while (pool.length) {
    const clash = (x) =>
      Number(top.some((y) => (y.customer && y.customer === x.customer) || y.theme === x.theme));
    pool.sort(
      (a, b) =>
        order({ ...a, tie: "" }, { ...b, tie: "" }) || clash(a) - clash(b) || a.tie.localeCompare(b.tie),
    );
    const x = pool.shift();
    if (previous.includes(x.link) && x.changed) alerts.push(x);
    if (ids.has(x.symbol)) x.reason ||= "같은 기업의 추가 경로";
    if (!x.reason && ids.size < 10) {
      ids.add(x.symbol);
      x.rank = ids.size;
      if (spent.has(x.demandKey)) x.reason = "같은 발주의 대안";
      else if (top.length >= 3) x.reason = "상단 세 자리 밖";
      else {
        x.shared = top
          .filter((y) => y.origin === x.origin || (y.customer && y.customer === x.customer))
          .map((y) => y.symbol);
        spent.add(x.demandKey);
        top.push(x);
      }
    } else x.reason ||= "내부 열 자리 밖";
    ranked.push(x);
  }
  const next = ranked.find((x) => x.reason);
  const last = top.at(-1);
  const axis =
    last && next
      ? [
          "검증 상태",
          "다음 분야",
          "경로 근거",
          "선반영",
          "확인 시점",
          "기업 비교",
          "원문",
          "사업 단계",
          "출처",
        ][last.weights.findIndex((w, i) => w !== next.weights[i])]
      : "";
  const compare =
    next && last ? [last.symbol, next.symbol, next.reason, axis || "공통 노출·최초 기록"].join(" · ") : "";
  const result = { ...fields, top, ranked, alerts, compare, leads: input.leads ?? [] };
  return { ...result, followups: options.reviewBatches ? chooseFollowup(result) : [] };
}
