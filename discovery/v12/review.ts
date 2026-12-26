import { z } from "zod";
import { neutral, type Observation } from "../v11/types.ts";
import type { Route } from "./research.ts";

const sentence = z.string().min(1).max(160);
export const critic = z.strictObject({
  verdict: z.enum(["study", "hold", "reject"]),
  weakest: sentence,
  counter: sentence,
  distinguish: sentence,
  rotation: sentence,
  growth: sentence,
});
export type Summary = {
  filings: number;
  mentions: number;
  profitUp: number;
  profitDown: number;
  commercial: number;
  news: number;
};
export function challenge(x: Observation, r: Route, signals: Summary) {
  return {
    system:
      "독립 산업 가설 심사. 제시된 관측만 사용. 추가 자료나 기업명을 추정하지 마라. JSON 객체 하나, 각 문장은 한국어 50자 이내.",
    text: `${JSON.stringify({ observation: neutral(x), proposition: r.topic, followUp: signals })}\n원사건에서 이 주제로의 전파를 반증하라. followUp은 사후 집계이며 당시 예측에 소급 금지. filings=조회한 기업 공시 수, mentions=관련 용어 출현 기업 수, profitUp/Down=전사 순이익률 전분기 증감 기업 수, commercial=같은 제품군의 확인된 추가 계약 발표 수, news=관련 기사 단서 수. 용어 출현·기업 총실적·동일 제품군 주문은 검토 대상 사업의 이익이나 고객 채택을 입증하지 않는다. 자료가 실제로 지지하는 범위와 남은 가장 약한 연결을 분리하라. 형식 {verdict:study(추적 가치 있음)|hold(근거 부족)|reject(논리 모순),weakest,counter:경쟁 설명,distinguish:구분할 수 있는 지표,rotation:1~3개월에 추적할 사건,growth:3~12개월에 추적할 지표}`,
  };
}
