// One entry per experiment. An archived study needs no connection to its old database.
import { readG16 } from "./readers/g16.mjs";
export const experiments = [
  { id: "g16-discovery", name: "G1.6 선제 발굴", kind: "trial", read: readG16 },
  {
    id: "g15-control",
    name: "G1.5 발굴 통제 시험",
    kind: "archive",
    date: "2026.12.28",
    question: "자료가 주어지면 다음 수혜 기업까지 연결할 수 있을까?",
    result: "응답 26건이 기본 기준을 통과했고, 22건은 제품까지 구분했습니다.",
    note: "6가지 사례에 자료 13건을 제공한 통제 시험입니다. 실제 웹에서 사건을 먼저 찾아내는 능력은 평가하지 않았습니다.",
    headers: ["조건", "응답", "기본 통과", "엄격 통과"],
    rows: [
      ["힌트 없음", 12, 12, 11],
      ["사건 지정", 12, 12, 11],
      ["사건·비교 기업 지정", 2, 2, 0],
    ],
    lesson:
      "알츠하이머 혈액검사에서 촬영용 약제 기업으로 이어지는 사례에서, 같은 회사의 수혜 제품과 제외할 제품을 함께 적었습니다. 기업을 맞힌 경우에도 어느 제품의 수요가 바뀌는지 구분해야 합니다.",
  },
];
