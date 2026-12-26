import { z } from "zod";
import { eligible, priceState, type Source } from "./domain.ts";
import type { Route } from "./engine.ts";

const proof = z.strictObject({
  id: z.string().min(1),
  origin: z.string().min(1),
  asOf: z.iso.date(),
  kind: z.enum(["contract", "confirmation", "denial", "selfSupply", "efficiency", "correction", "alternate"]),
  edge: z.string(),
  issuer: z.string(),
  replaces: z.string().optional(),
});
export type Proof = z.infer<typeof proof>;
export function adjudicate(path: string[], ticker: string, items: Proof[], asOf: string) {
  const valid = items
    .map((x) => proof.parse(x))
    .filter((x) => x.asOf <= asOf && x.issuer === ticker && path.includes(x.edge));

  return path.map((edge) => {
    const removed = new Set(
      valid.filter((x) => x.edge === edge && x.kind === "correction").map((x) => x.replaces),
    );
    const facts = valid.filter((x) => x.edge === edge && !removed.has(x.id));
    const direct = facts.some((x) => x.kind === "contract");
    const count = new Set(facts.filter((x) => x.kind === "confirmation").map((x) => x.origin)).size;
    const invalid = facts.some((x) => ["denial", "selfSupply", "efficiency"].includes(x.kind));
    const positive = direct || count >= 2;
    return {
      edge,
      state: invalid ? (positive ? "conflict" : "challenged") : positive ? "supported" : "inferred",
      count,
      refs: facts.map((f) => f.id),
    };
  });
}
export type Metrics = {
  price: number | null;
  mentions: number | null;
  forecasts: number | null;
  runwayDays: number;
  catalystDays: number;
  dilutionVerified: boolean;
  customerRiskChecked: boolean;
  liquid: boolean;
  debtChecked: boolean;
};
export function verify(r: Route, ticker: string, proofs: Proof[], metrics?: Metrics) {
  const path = [r.rule.demand, r.rule.via, ticker];
  const chain = adjudicate(path, ticker, proofs, r.day);
  const exposure = chain.every((e) => e.state === "supported");
  const priced = metrics ? priceState(metrics.price, metrics.mentions, metrics.forecasts) : "unknown";
  const missing: string[] = [];
  if (!exposure) missing.push("외부 발주·매출 귀속");
  if (priced === "unknown") missing.push("관심도·이익 전망");
  if (!metrics) missing.push("자금·희석·유동성");
  const pass =
    r.firms.some((f) => f.ticker === ticker) &&
    r.status === "watch" &&
    !!metrics &&
    eligible({ ...metrics, exposure, priced });
  if (!pass && !missing.length) missing.push("편입 조건 미달");
  return { ticker, chain, missing, eligible: pass, priced };
}
export function classifyScope(a: Source) {
  const s = `${a.title} ${a.summary}`;
  if (/University of|university research/i.test(s)) return "대학 계약. 상장사 지출 경로 미확인";
  if (/reference design|blueprint|toolkit|open.source|research lab/i.test(s))
    return "설계·연구 단계. 발주 미확인";
  if (/agreement|partnership|collaborat/i.test(s)) return "제휴 발표. 거래 규모·귀속 미확인";
  return "기업별 수주 근거 미확인";
}
