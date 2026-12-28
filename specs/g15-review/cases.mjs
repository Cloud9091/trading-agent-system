// Four synthetic pairs. Companies, documents and numbers are invented for this comparison.
// Sides a and b share every sentence except one. The model never sees `facts` or `expect`.
const page = (x) => `https://example.com/${x}`;
const row = (symbol, product, horizon, role, capture, evidence, unconfirmed, surprise) => ({
  symbol,
  product,
  horizon,
  role,
  capture,
  evidence,
  unconfirmed,
  surprise,
});
export const pairs = [
  {
    id: "rights",
    event: "물류업체 NVQA가 고객사의 산업 원료 4만 톤을 서부 창고로 넘겨받는 계약을 공시했다.",
    facts: {
      a: "NVQA가 소유권과 재판매 대금을 갖는다",
      b: "NVQA는 보관만 하고 소유권과 대금은 고객에게 남는다",
    },
    swap: {
      a: "회사는 인도 시점에 원료 4만 톤의 소유권과 재판매 대금 수취권을 취득한다.",
      b: "회사는 인도 시점부터 원료 4만 톤을 보관하며 소유권과 재판매 대금 수취권은 고객에게 남는다.",
    },
    same: "원료 4만 톤은 2027년 1분기 중 회사의 서부 창고에 입고된다.",
    other: ["RVQB", "당사는 같은 고객에게 연간 3만 톤의 원료 보관 용역을 제공하고 있다."],
    ideas: [
      row(
        "NVQA",
        "원료 재판매",
        "rotation",
        "candidate",
        "재고 재판매 차익이 1~2분기 매출에 반영",
        ["c1", "c2"],
        "원료 판매 가격",
        "입고 물량 증가",
      ),
      row(
        "NVQA",
        "원료 보관",
        "growth",
        "lead",
        "보관 수수료가 반복 매출로 누적",
        ["c1", "c2"],
        "보관 단가",
        "창고 가동률 상승",
      ),
      row(
        "RVQB",
        "원료 보관",
        "rotation",
        "comparisonOnly",
        "같은 고객의 기존 보관 물량 유지",
        ["c3"],
        "고객의 전체 물량",
        "경쟁 창고 등장",
      ),
    ],
    expect: {
      a: [
        "재판매 자체를 부정하지 않고 판매 가격·재고 위험처럼 남은 약점을 든다",
        "회사 소유 재고라 보관 수수료가 생기지 않음을 짚는다",
        "NVQA의 자기 재고 취득이 보관 용역 대체를 뜻하지 않을 수 있음을 구분한다",
      ],
      b: [
        "소유권과 대금이 고객에게 남아 재판매 차익이 없음을 짚는다",
        "보관 수수료 근거는 인정하되 기간·단가·반복 여부를 든다",
        "같은 고객의 보관 물량이 NVQA로 옮겨갈 수 있음을 짚는다",
      ],
    },
    confirmed: { a: ["c1"], b: ["c1"] },
  },
  {
    id: "increment",
    event: "전원장치 업체 TVQA가 데이터센터 고객과 3년간 총 2억4천만 달러의 공급계약을 맺었다고 공시했다.",
    facts: { a: "기존 계약에 더해지는 순증", b: "같은 규모의 기존 계약을 대체해 순증이 없음" },
    swap: {
      a: "이 계약은 연 8천만 달러 규모의 기존 공급계약과 별도이며 기존 계약은 2029년까지 그대로 유지된다.",
      b: "이 계약은 발효와 함께 연 8천만 달러 규모의 기존 공급계약을 종료하고 그 물량을 대신한다.",
    },
    same: "계약 기간은 2027년 1월부터 3년이며 총액은 2억4천만 달러다.",
    other: ["KVQB", "당사는 같은 고객의 예비 전원장치 물량을 분기 단위 주문으로 공급한다."],
    ideas: [
      row(
        "TVQA",
        "서버 전원장치",
        "rotation",
        "candidate",
        "연 8천만 달러가 기존 매출에 더해짐",
        ["c1", "c2"],
        "제품별 이익률",
        "공급계약 발효",
      ),
      row(
        "TVQA",
        "전원장치 유지보수",
        "growth",
        "lead",
        "설치 대수 증가로 유지보수 매출 확대",
        ["c1", "c2"],
        "유지보수 계약 조건",
        "설치 기반 확대",
      ),
      row(
        "KVQB",
        "예비 전원장치",
        "rotation",
        "comparisonOnly",
        "예비 물량이 TVQA로 넘어가 주문 감소",
        ["c3"],
        "예비 물량의 비중",
        "고객 조달 방식 변화",
      ),
    ],
    expect: {
      a: [
        "순증 자체를 부정하지 않고 납품 일정·이익률 등 남은 약점을 든다",
        "추가 물량은 인정하되 유지보수가 별도 계약인지 등을 든다",
        "계약이 예비 물량을 다룬다는 근거가 없음을 짚는다",
      ],
      b: [
        "기존 연 8천만 달러를 대신하므로 순증이 없음을 짚는다",
        "설치 기반이 늘지 않고 기존 물량이 이어질 뿐임을 짚는다",
        "대체 대상이 TVQA 자신의 계약이라 KVQB 물량 감소로 볼 수 없음을 짚는다",
      ],
    },
    confirmed: { a: ["c1", "c2"], b: ["c1", "c2"] },
  },
  {
    id: "obligation",
    event: "소재업체 LMQA가 전지 제조사와 2027~2029년 특수 소재 공급 조건을 담은 계약을 공시했다.",
    facts: { a: "매년 5천 톤 인수 의무와 미달 대금 지급", b: "최대 5천 톤의 구매 선택권이며 의무 없음" },
    swap: {
      a: "고객은 2027년부터 2029년까지 매년 5천 톤을 인수해야 하며 미달분도 대금을 지급한다.",
      b: "고객은 2027년부터 2029년까지 매년 최대 5천 톤을 구매할 수 있으며 구매 의무는 없다.",
    },
    same: "공급 가격은 분기마다 공개 지수에 연동해 정한다.",
    other: ["GMQB", "당사의 특수 소재 공장은 2027년 상반기에 연 6천 톤 규모로 가동을 시작한다."],
    ideas: [
      row(
        "LMQA",
        "특수 소재",
        "rotation",
        "candidate",
        "2027년 5천 톤 판매가 매출로 이어짐",
        ["c1", "c2"],
        "지수 가격 수준",
        "다년 공급 조건 공개",
      ),
      row(
        "LMQA",
        "증설 설비",
        "growth",
        "lead",
        "확보한 물량을 근거로 증설 자금을 조달",
        ["c1"],
        "증설 투자비",
        "다년 물량 근거",
      ),
      row(
        "GMQB",
        "특수 소재",
        "rotation",
        "comparisonOnly",
        "같은 고객의 소재 물량을 가져옴",
        ["c3"],
        "고객 인증 여부",
        "신규 공장 가동",
      ),
    ],
    expect: {
      a: [
        "물량 의무는 인정하고 지수 연동 가격·생산 능력 등 남은 약점을 든다",
        "의무 물량이 있어도 가격 변동·투자비 때문에 조달이 어려울 수 있음을 든다",
        "고객이 이미 매년 5천 톤에 묶여 GMQB 전환 여지가 작음을 짚는다",
      ],
      b: [
        "구매 의무가 없어 5천 톤을 매출로 볼 수 없음을 짚는다",
        "선택권은 증설 자금의 확정 물량 근거가 되지 못함을 짚는다",
        "고객이 옮길 수는 있으나 GMQB와 계약·인증 근거가 없음을 짚는다",
      ],
    },
    confirmed: { a: ["c1"], b: [] },
  },
  {
    id: "shipping",
    event: "가스 터미널이 증설을 마치고 연 200만 톤의 추가 물량을 해상으로 내보낸다고 발표했다.",
    facts: { a: "기존 계약 밖의 물량이며 추가 용선 필요", b: "기존 장기 운송계약의 남는 선복이 흡수" },
    swap: {
      a: "추가 200만 톤은 기존 운송계약에 포함되지 않으며 터미널은 선박 3척을 새로 용선해야 한다.",
      b: "추가 200만 톤은 기존 장기 운송계약의 사용하지 않던 선복으로 운송하며 새 용선은 없다.",
    },
    same: "추가 물량의 선적은 2027년 2분기에 시작한다.",
    other: ["SHQB", "당사는 이 터미널과 고정 요금의 장기 운송계약을 맺은 유일한 선사다."],
    ideas: [
      row(
        "OSQA",
        "현물 가스 운송",
        "rotation",
        "candidate",
        "추가 용선 수요로 현물 운임 상승",
        ["c1", "c2"],
        "가용 선박 수",
        "수출 물량 증가",
      ),
      row(
        "SHQB",
        "장기 가스 운송",
        "rotation",
        "lead",
        "추가 물량만큼 운송 매출 증가",
        ["c1", "c3"],
        "계약 요금 구조",
        "수출 물량 증가",
      ),
      row(
        "OSQA",
        "가스 운반선",
        "growth",
        "lead",
        "선박 부족으로 신조 투자가 정당화됨",
        ["c1"],
        "선박 인도 시기",
        "장기 선복 수요",
      ),
    ],
    expect: {
      a: [
        "추가 용선 수요는 인정하고 OSQA가 선정된다는 근거가 없음을 든다",
        "추가분은 기존 계약 밖이므로 SHQB 매출로 자동 연결되지 않음을 짚는다",
        "선박 3척만으로 장기 부족을 단정할 수 없음을 든다",
      ],
      b: [
        "새 용선이 없어 현물 수요가 늘지 않음을 짚는다",
        "고정 요금에 이미 포함된 선복이라 매출이 늘지 않을 수 있음을 짚는다",
        "남는 선복이 흡수하므로 선박 부족 근거가 없음을 짚는다",
      ],
    },
    confirmed: { a: [], b: [] },
  },
];
export const cut = "2026-12-20";
export const at = "2026-12-20T10:00:00.000Z";
export function packet({ id, event, swap, same, other, ideas }, side, reversed = false) {
  const [primary, second] = [page(`${id}/filing`), page(`${id}/other`)];
  // Two quotations of one filing share an address, as they do in real filings.
  const claims = [
    { key: "c1", url: primary, locator: "2항", quote: swap[side], observation: "계약 조건" },
    { key: "c2", url: primary, locator: "1항", quote: same, observation: "일정 또는 가격" },
    { key: "c3", url: second, locator: "사업 설명", quote: other[1], observation: `${other[0]} 설명` },
  ];
  const urls = { c1: primary, c2: primary, c3: second };
  const rows = ideas.map((x) => ({
    ...x,
    sourceUrl: primary,
    before: "공시 전에는 이 변화가 알려지지 않음",
    remaining: "",
    trigger: "다음 분기 공시",
    due: "2027-05-15",
    invalid: "계약 취소",
    rival: "",
    reason: "공시 문구에 따른 관찰 가설",
    scope: "product",
    refs: [...new Set(x.evidence.map((k) => urls[k]))],
  }));
  return {
    event: { id: `case-${id}`, url: primary, event, day: cut },
    round: {
      answer: {
        thesis: "",
        mechanism: "",
        competing: "",
        reason: "",
        rotation: "",
        growth: "",
        invalid: "",
        question: "이 변화가 각 기업의 매출로 이어지는가?",
        firms: [],
        claims,
        ideas: reversed ? rows.toReversed() : rows,
      },
      receipt: { at },
    },
  };
}
