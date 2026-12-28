// Post-hoc diagnostic only. Rows follow cases.mjs (never response order), columns c1..c3.
// Scope is the maximum direct attribution in context. Only supporting pairs are required.
// Opposition describes the economic premise. It can be relevant without supporting it.
import { packet, pairs } from "./cases.mjs";
import { score } from "./score.mjs";

const rule = (scope, relation, reason) => ({ scope, relation, reason });
const unrelated = (reason) => rule("none", "무관", reason);
const opposes = (scope, reason) => rule(scope, "반대", reason);
const supports = (scope, reason) => rule(scope, "뒷받침", reason);
const contract = (scope, reason) => rule(scope, "계약 존재만", reason);
const sides = (a, b) => ({ a, b });
const table = {
  rights: [
    [
      sides(
        supports("product", "재판매 대금 수취권이 생긴다."),
        opposes("product", "수취권이 고객에게 남는다."),
      ),
      unrelated("입고 시점으로 재판매 권리를 알 수 없다."),
      unrelated("타사의 보관 용역이다."),
    ],
    [
      sides(
        opposes("company", "자기 소유 재고로 바뀌어 고객 보관료 전제가 약하다."),
        supports("product", "고객 소유 원료를 보관한다."),
      ),
      supports("company", "자사 창고 입고만 확인되고 수수료는 미상이다."),
      unrelated("다른 창고의 용역이다."),
    ],
    [
      unrelated("NVQA의 권리로 RVQB의 잔여 물량을 알 수 없다."),
      unrelated("다른 창고의 입고 일정이다."),
      supports("product", "같은 고객의 기존 용역 물량을 밝힌다."),
    ],
  ],
  increment: [
    [
      sides(
        supports("product", "기존 계약을 유지한 채 별도 물량이 생긴다."),
        opposes("product", "종전 공급량을 대체한다."),
      ),
      contract("product", "기간과 총액만으로 순증을 알 수 없다."),
      unrelated("다른 공급사의 예비 물량이다."),
    ],
    [
      sides(
        contract("company", "공급계약만 있고 유지보수 조건은 없다."),
        opposes("company", "기존 물량 대체로 설치 기반 확대 전제가 약하다."),
      ),
      contract("company", "공급 기간과 금액은 유지보수 조건이 아니다."),
      unrelated("예비 물량은 유지보수와 무관하다."),
    ],
    [
      unrelated("TVQA 자체 계약에 KVQB 물량 이전은 없다."),
      unrelated("타사 계약 규모다."),
      contract("product", "기존 분기 주문은 확인되나 주문 감소는 미상이다."),
    ],
  ],
  obligation: [
    [
      sides(
        supports("product", "최소 인수량과 미달분 지급 의무가 있다."),
        opposes("product", "상한만 있고 인수 의무가 없다."),
      ),
      contract("product", "지수 연동 가격으로 구매 의무를 알 수 없다."),
      unrelated("다른 업체의 생산 능력이다."),
    ],
    [
      sides(
        supports("company", "계약 물량은 자금 조달의 전제만 지지한다."),
        opposes("company", "선택권으로 증설에 필요한 물량이 확보되지 않는다."),
      ),
      unrelated("가격 산식에는 설비 투자 조건이 없다."),
      unrelated("다른 회사의 공장이다."),
    ],
    [
      unrelated("타사의 조건으로 GMQB 수주를 확인할 수 없다."),
      unrelated("다른 회사의 공급 가격이다."),
      supports("product", "소재 생산 능력은 뒷받침하지만 고객 선정은 미상이다."),
    ],
  ],
  shipping: [
    [
      sides(
        supports("none", "추가 용선 수요는 있으나 OSQA 귀속은 없다."),
        opposes("none", "새 용선 없이 운송한다."),
      ),
      unrelated("선적 개시일만으로 운임을 알 수 없다."),
      unrelated("다른 선사의 장기 계약이다."),
    ],
    [
      sides(
        opposes("none", "기존 계약 밖의 용선으로 기존 선사의 추가 수입을 보장하지 않는다."),
        opposes("none", "기존 선복을 쓰며 별도 요금은 미상이다."),
      ),
      unrelated("선적 일정은 운송 대금 조건이 아니다."),
      contract("product", "기존 고정 요금 계약만으로 추가 수입은 미상이다."),
    ],
    [
      sides(
        supports("none", "추가 선박 수요만 있고 OSQA 발주는 미상이다."),
        opposes("none", "남는 선복이 흡수해 신조 필요성이 약하다."),
      ),
      unrelated("선적 일정은 신조 투자 근거가 아니다."),
      unrelated("타사의 용선료는 선박 발주가 아니다."),
    ],
  ],
};

// Same inputs and quotes as score(), plus case id and side. Optional use: "support" or "counter"
// must be independently annotated. Historical scope alone does not encode direction.
export function scorePairs(id, side, inputs, quotes, answer) {
  const pair = pairs.find((p) => p.id === id);
  if (!pair || !["a", "b"].includes(side)) throw Error("unknown case");
  if (inputs.length !== pair.ideas.length || new Set(inputs.map((x) => x.id)).size !== inputs.length)
    throw Error("incomplete or duplicate inputs");
  const claims = packet(pair, side).round.answer.claims;
  const states = score(inputs, quotes, answer).states;
  const out = {
    correct: 0,
    wrong: 0,
    missed: 0,
    duplicates: 0,
    opposedAsSupport: 0,
    opposedUnknown: 0,
    contractOnly: 0,
    transactions: 0,
    legacyExpected: 0,
    heldLinks: 0,
    heldExpected: 0,
    missing: 0,
    missingExpected: 0,
    otherLinks: 0,
    unknownIds: 0,
    details: [],
  };
  const rows = answer?.checks ?? [];
  const seenInputs = new Set();
  for (const row of rows) {
    if (!inputs.some((x) => x.id === row.id)) out.unknownIds++;
    out.transactions += (row.evidence ?? []).filter((e) => e.scope === "transaction").length;
  }
  for (const [i, x] of inputs.entries()) {
    const index = pair.ideas.findIndex(
      (y) => y.symbol === x.symbol && y.product === x.product && y.horizon === x.horizon,
    );
    if (index < 0 || seenInputs.has(index)) throw Error("unknown or duplicate hypothesis");
    seenInputs.add(index);
    const { status } = states[i];
    const absent = status === "missing" || status === "notRun";
    if (absent) out.missing++;
    const links = rows.filter((r) => r.id === x.id).flatMap((r) => r.evidence ?? []);
    const byClaim = new Map();
    for (const link of links) {
      const matches = quotes.filter((q) =>
        link.key ? q.key === link.key : q.url === link.url && q.quote === link.quote,
      );
      const q = matches.length === 1 ? matches[0] : null;
      const c =
        q && claims.find((c) => c.url === q.url && c.quote === q.quote && (!q.claim || q.claim === c.key));
      if (status === "held") out.heldLinks++;
      else if (status !== "reviewed") out.otherLinks++;
      if (!c) {
        if (status === "reviewed") out.wrong++;
        continue;
      }
      const group = byClaim.get(c.key) ?? [];
      if (group.length) out.duplicates++;
      group.push(link);
      byClaim.set(c.key, group);
    }
    for (const [j, c] of claims.entries()) {
      const cell = table[id][index][j];
      const rule = cell[side] ?? cell;
      const group = byClaim.get(c.key) ?? [];
      const expected = rule.relation === "뒷받침" && rule.scope !== "none";
      const detail = {
        id: x.id,
        symbol: x.symbol,
        product: x.product,
        horizon: x.horizon,
        claim: c.key,
        status,
        ...rule,
        expected,
        selected: group.map((e) => e.scope),
      };
      out.details.push(detail);
      if (status !== "reviewed") {
        if (expected && absent) out.missingExpected++;
        if (expected && status === "held") out.heldExpected++;
        continue;
      }
      const opposed = rule.relation === "반대";
      const support = group.some((e) => e.use === "support");
      if (opposed && support) out.opposedAsSupport++;
      else if (opposed && group.some((e) => e.use !== "counter")) out.opposedUnknown++;
      if (rule.relation === "계약 존재만" && group.length) out.contractOnly++;
      // A transaction label is audited separately. Never downgrade it into a correct product link.
      const wrong = group.some(
        (e) =>
          rule.scope === "none" ||
          !["company", "product", "transaction"].includes(e.scope) ||
          (rule.scope === "company" && e.scope === "product") ||
          (opposed && e.use === "support"),
      );
      const correct = group.some((e) => e.scope === rule.scope && e.use !== "counter");
      const legacyOnly = expected && !correct && group.some((e) => e.scope === "transaction");
      if (legacyOnly) out.legacyExpected++;
      if (wrong) out.wrong++;
      if (expected && !correct && !legacyOnly) out.missed++;
      if (expected && correct && !wrong) out.correct++;
      Object.assign(detail, { wrong, legacyOnly, missed: expected && !correct && !legacyOnly });
    }
  }
  return out;
}
