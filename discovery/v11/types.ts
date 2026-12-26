import { z } from "zod";
import { hash, names, peers } from "../domain.ts";
export const axes = ["earnings", "market", "adoption"] as const;
export type Axis = (typeof axes)[number];
export const labels: Record<Axis, string> = {
  earnings: "기업 이익",
  market: "시장 지출",
  adoption: "기술 채택",
};
const str = z.string().trim().min(1).max(240);
export const direction = z.enum(["up", "down", "flat", "unknown"]);
export type Direction = z.infer<typeof direction>;
const measure = z.strictObject({
  metric: str,
  axis: z.enum(axes),
  unit: str,
  prior: z.number().nullable(),
  now: z.number(),
  basis: z.enum(["previous", "consensus", "guidance"]),
  baselineAsOf: z.iso.date().nullable(),
});
export const observation = z
  .strictObject({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
    origin: str,
    day: z.iso.date(),
    observed: z.union([z.iso.date(), z.iso.datetime({ offset: true })]),
    group: str,
    feed: z.enum(["SEC", "G17", "product", "external"]),
    url: z.url({ protocol: /^https$/ }),
    digest: str,
    issuer: str.nullable(),
    facts: z.array(measure),
    tags: z.array(str).min(1),
    rights: z.enum(["derived", "private"]),
    supersedes: str.nullable(),
    baselineSource: str.nullable(),
  })
  .refine((x) => x.facts.every((f) => f.prior === null || (!!f.baselineAsOf && f.baselineAsOf < x.day)));
export type Observation = z.infer<typeof observation>;
export const hypothesis = z.strictObject({
  earnings: direction,
  market: direction,
  adoption: direction,
  change: str,
  topic: str,
  mechanism: str,
  alternative: str,
  rotation: str,
  growth: str,
  invalid: str,
});
export const critique = z.strictObject({
  verdict: z.enum(["consider", "hold", "reject"]),
  counter: str,
  test: str,
  proxy: z.enum(["none", ...peers]),
  fit: z.enum(["direct", "weak", "none"]),
});
export type Hypothesis = z.infer<typeof hypothesis>;
export type Critique = z.infer<typeof critique>;
export function neutral(x: Observation) {
  if (x.rights !== "derived") throw Error("NO_RIGHTS");
  // Only derived, de-identified descriptors. Unknown expectations stay unknown.
  return {
    category: x.group,
    tags: x.tags,
    metrics: x.facts.map((f) => ({
      metric: f.metric,
      basis: f.basis,
      unit: f.unit,
      change: f.prior == null ? "기준 없음" : f.now > f.prior ? "증가" : f.now < f.prior ? "감소" : "같음",
      from: f.prior === null ? "미상" : Math.sign(f.prior),
      to: Math.sign(f.now),
    })),
  };
}
export function prompt(x: Observation, idea?: Hypothesis) {
  const payload = neutral(x);
  const system =
    "산업 연구용. 주어진 자료만 사용. 특정 기업·시세·시기·수치나 실적 컨센서스를 추측하지 말 것. JSON 하나만, 서술은 필드마다 한국어 60자 이내. 추론은 조건부로. 전기 대비 실적 변화는 계절성이 있고 산업 전체의 지출이나 도입 확정이 아니다.";
  if (!idea)
    return {
      system,
      text: `${JSON.stringify(payload)}\n기업 이익, 시장 총지출, 기술 채택의 향후 방향을 각각 up/down/flat/unknown으로 추정. 근거 없으면 unknown. 한 가지 변화로 주목받을 구체적 2·3차 병목이나 대체 산업을 자유롭게 제시. 매출 증가를 가정하지 말 것. 전체 필드 {earnings,market,adoption,change:새롭게 가능한 변화,topic:하위 분야명,mechanism:구매자→지출 또는 비용절감→수혜,alternative:다른 수혜 경로나 무변화,rotation:1~3개월 내 확인할 실제 촉매,growth:3~12개월 사업 지표,invalid:기각 조건}`,
    };
  return {
    system,
    text: `${JSON.stringify({ evidence: payload, proposition: idea.topic })}\n독립 검토. 이 자료에서 이 분야로 관심이 전파될 개연성을 검토해라. 출력 {verdict:consider(조사 가치 있음)/hold(근거 부족)/reject(무관 혹은 모순),counter:가장 강한 반례,test:구분할 관측,proxy:아래 후보 코드 또는 none,fit:direct(해당 하위 분야 자체를 대표)/weak(광범위·간접)/none(해당 없음)}. 주제를 억지로 끼워맞추지 말고 대리 지표는 가장 가까운 산업군 하나만 선택. ${peers.map((p) => `${p}=${names[p]}`).join(",")}`,
  };
}
export type Pair = {
  idea: Hypothesis;
  critic: Critique;
  conditions: Scenarios;
  keys: [string, string, string];
};
export function requestId(model: string, x: Observation, idea?: Hypothesis) {
  return hash([model, prompt(x, idea)]);
}
// biome-ignore lint/suspicious/noThenProperty: fixed JSON response field, never callable
const scenario = z.strictObject({ if: str, then: direction });
export const scenarios = z.strictObject({ earnings: scenario, market: scenario, adoption: scenario });
export type Scenarios = z.infer<typeof scenarios>;
export function scenarioPrompt(x: Observation, idea: Hypothesis) {
  return {
    system:
      "조건부 사업 가설을 설계한다. 현재 확정된 전망이나 매매 신호가 아니다. 외부 정보, 수치, 기업명, 티커 금지. JSON 객체만 작성.",
    text: `${JSON.stringify({ observation: neutral(x), topic: idea.topic, route: idea.mechanism })}\n같은 하위 산업에 대해 관점별로 확인 가능한 선행 조건을 하나씩 가정하고 그 조건이 충족된 경우의 방향을 기록한다. 결과 자체를 조건으로 반복하지 않는다. 예: 외주 계약이 유상으로 전환되면 시장 지출 up. 상충·대체 가능성도 고려. earnings=공급기업 이익,market=업계 전체 지출,adoption=실제 반복 채택. then은 up/down/flat/unknown 중 하나. if는 40자 이내 한국어. 형식 {earnings:{if,then},market:{if,then},adoption:{if,then}}`,
  };
}
export const scenarioId = (model: string, x: Observation, idea: Hypothesis) =>
  hash([model, scenarioPrompt(x, idea)]);
