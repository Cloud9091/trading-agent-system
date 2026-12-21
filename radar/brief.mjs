import { createHash } from "node:crypto";
import { history, record } from "./store.mjs";

const key = (data) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
export function prompt({ date, from, evidence, above, wasAbove, total }) {
  const facts = evidence.map((x) => [x.name, x.prevPhase, x.phase, +x.prev.toFixed(1), +x.rs.toFixed(1)]);
  return `대시보드용 한국어 시장 해석. 제공한 숫자만 근거로 사용하고 도구, 외부자료, 에이전트, 출처 표시 없이 작성. ${from}와 ${date}에 각각 끝나는 최근 20거래일 SPY 대비 초과수익률(%p)을 비교한다. 시장 상회 섹터는 ${total}개 중 ${wasAbove}개에서 ${above}개로 변했다. 대표 관측 [분야,이전 상태,현재 상태,이전 초과수익률,현재 초과수익률] ${JSON.stringify(facts)}. 세부 테마와 섹터는 구별한다. 가격만으로 자금흐름, 뉴스, 원인, 절대 상승을 단정하지 마라. 매매 권고 금지. 숫자는 UI에서 보여주니 문장에 숫자와 티커를 생략하되 문장마다 마침표를 써라. 인과관계를 지어내지 마라. 첫 문장에서 분야 이름과 변화의 의미를 단정적이지 않게 두괄식으로, 두번째는 집중이나 확산 판단의 근거를 구체적으로, 마지막은 이 판단이 바뀔 관찰 조건을 제시. 각 문장은 한글로 자연스럽게. JSON만 출력 {"headline":"핵심 판단 46자 이내","why":"판단 근거 100자 이내","watch":"다음 확인 조건 80자 이내"}`;
}
export function parseBrief(text) {
  const data = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  const fields = {};
  for (const [k, max] of Object.entries({ headline: 65, why: 145, watch: 110 })) {
    const v = data[k];
    if (typeof v !== "string" || !/[가-힣]/.test(v) || v.length > max || /[0-9<>]|https?:|[\r\n]/i.test(v))
      throw Error(`invalid field ${k}`);
    fields[k] = v.trim();
  }
  return fields;
}
export async function brief(db, id, data, config, ask) {
  if (!data) return;
  const observations = { ...data };
  delete observations.thresholds;
  const signature = key(observations);
  const prior = history(db, id, "brief");
  const cached = prior.find((x) => x.period === data.date);
  if (cached) return cached.signature === signature ? cached : { status: "revised" };
  if (!data.events.length) return { status: "quiet" };
  if (!config?.enabled) return { status: "off" };
  const signals = data.events.map((e) => `${e.id}-${e.phase}`);
  const recent = prior.find((x) => x.status === "ok" && x.period >= data.from && x.period < data.date);
  if (recent && signals.every((s) => recent.signals.includes(s))) return { status: "repeat" };
  if (!ask)
    return {
      status: history(db, id, "brief-attempt").some((a) => a.period === data.date)
        ? "unavailable"
        : "pending",
    };
  if (!record(db, id, "brief-attempt", data.date, { signature })) return { status: "unavailable" };
  try {
    const answer = await ask(prompt(data));
    if (!answer.complete) throw Error("incomplete briefing");
    const body = { status: "ok", signature, signals, model: answer.model, ...parseBrief(answer.text) };
    record(db, id, "brief", data.date, body);
    console.log("brief", body.model, answer.usage, body.headline);
    return body;
  } catch (e) {
    console.error("AI brief unavailable", e.name);
    return { status: "unavailable" };
  }
}
