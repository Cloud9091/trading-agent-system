# G1.6 구현계획

2026-12-28 확정 · [전체 설계](architecture.ko.md) · [상세설계](design.ko.md)

## 1. 원칙

- 새 경로를 옆에 만든다. G1.3과 G1.5의 발굴 코드를 고쳐 쓰지 않는다.
- 부품을 완성한 뒤 잇지 않고, 첫날부터 브리핑 한 장까지 이어진 상태로 만든다.
- 합성 문제로 발굴 능력을 다시 시험하지 않는다. 실제 웹에서 본다.
- 누락 한 건으로 규칙을 만들지 않는다. 같은 단계의 누락이 반복될 때 한 달에 하나만 고친다. 새 규칙을 넣으면 기존 규칙 하나를 뺀다.

## 2. 파일

| 파일 | 하는 일 | 주요 함수 |
|---|---|---|
| `discovery/daily/run.mjs` | 회차 실행, 재개, 사용량, 반응 기록 | `day` |
| `discovery/daily/lanes.mjs` | 세 갈래와 A′, 이야기 판본, 후보 등록 | `explore` `again` `tell` `standing` `ledger` `observe` `trace` `register` `snapshot` |
| `discovery/daily/moves.mjs` | 시장 효과 제거, 함께 움직이는 무리, 혼자 움직인 기업, 전망 괴리 | `moves` `apart` |
| `discovery/daily/brief.mjs` | 갈래별 자리의 선택, 기업 조사, 반론, 세 갈래 출처까지 근거 표시, 글과 C 없는 비교본 | `pool` `label` `compare` `studies` `introduced` `brief` |
| `discovery/daily/market.mjs` | 가격, 이익 전망, 업종 등락, 명부, 대조 종목, 전 종목 종가 | `facts` `board` `universe` `company` `controls` `closes` `series` `traded` `trends` |
| `discovery/daily/ask.mjs` | 모델 호출 한 번과 그 기록 | `ask` `prompt` |
| `discovery/daily/shape.mjs` | 답의 형식 | zod 정의 |
| `discovery/daily/db.mjs` | 표 7개와 수정 금지 | `open` |
| `discovery/daily/page.mjs` | 브리핑 화면, 사용량 표, 갈래별 기여 표 | `render` `usage` `gain` |
| `discovery/daily/schedule.mjs` | 10거래일 비교 시험의 임시 예약. 시험이 끝나면 지운다 | `due` `install` `remove` |
| `discovery/daily/prompts/*.ko.md` | 질문. 공통 규칙과 작성법은 한 번만 적는다 | |
| `discovery/daily/daily.test.mjs` | 오프라인 시험 | |
| `discovery/hybrid/runtime/codex.mjs` (수정) | 검색어, 결과에 뜬 주소, 연 주소를 영수증에 추가 | `stream` |

기존 코드에서 쓰는 것은 `runtime/codex.mjs`의 `invoke`와 `documents.mjs`의 `download`·`match`·`shareReads`뿐이다.

## 3. 실행

```sh
cd development-g16
node --experimental-strip-types discovery/daily/run.mjs day                # 새 회차
node --experimental-strip-types discovery/daily/run.mjs day <회차>         # 중단된 회차 이어 가기
node --experimental-strip-types discovery/daily/run.mjs trial [회차]     # 비교 시험: A′와 C 없는 브리핑을 더한다
node --experimental-strip-types discovery/daily/run.mjs gain [회차]       # 갈래별 후보·단독 발견·조사·브리핑
node --experimental-strip-types discovery/daily/run.mjs page [회차]        # 화면만 다시 만들기
node --experimental-strip-types discovery/daily/run.mjs usage [회차]       # 토큰과 검색 기록
node --experimental-strip-types discovery/daily/run.mjs react 티커 interested|known|unconvinced
node --experimental-strip-types --test discovery/daily/*.test.mjs
```

결과는 `development-g16/evaluation/g16/`에만 생긴다. 비교 시험 기간에만 아래 5절의 임시 예약이 돈다.

## 4. 단계와 완료 증거

| 단계 | 할 일 | 끝났다고 볼 증거 | 상태 |
|---|---|---|---|
| 1 | 백지 탐색 → 비교 → 브리핑 | 종목과 사건을 지정하지 않은 실제 회차가 브리핑까지 간다. 입력에 기존 후보·이야기·전문가 글이 없다 | [결과](g16-first/results.ko.md) |
| 2 | 이야기 지도와 선제 추론 | 두 번째 회차가 첫 지도를 읽고, 바뀐 이야기만 새 판본으로 쌓으며 이유를 적는다 | [결과](g16-first/results.ko.md). 새 판본 쌓기는 [세 번째 회차](g16-market/results.ko.md)에서 실제로 확인 |
| 3 | 주간 누락 진단 | 아래 규칙대로 나온 첫 보고서 | 21거래일 기록 뒤 |
| 4 | 시장 역추적 갈래(C) | C가 후보를 추가만 하고, 꺼도 A·B가 받는 질문이 같다. 종목 지정 없는 실제 회차가 브리핑까지 간다 | [결과](g16-market/results.ko.md) |
| 5 | 순증 기여와 선행성 | 갈래별 단독 발견과 전문가 첫 언급까지의 시차 | `trial`과 `gain`으로 회차별 기여 확인. [전문가 비교 기준](g16-compare/criteria.ko.md)은 시작 전에 정했고 연결은 병행 시험 중에 한다 |

**3단계 규칙** — `universe`에서 21일 초과수익 상위 5% 종목을 규칙으로 뽑고, 같은 수의 오르지 않은 비슷한 종목을 섞는다. 결과를 가린 채 "당시 공개 단서가 있었나"를 먼저 판정한다. 단서가 없었으면 실패로 세지 않는다. 있었으면 `calls`의 결과 주소 → 연 주소 → `changes`·`seen` → `leads` → `briefs` 순으로 어디까지 왔는지 적는다.

## 5. 실시장 비교

G1.3과 10거래일 나란히 돌린다. 중간에 질문을 고치면 새 판본으로 다시 센다.

- **기간** — 미국 거래일 2026-12-29~2027-01-12. 사용자가 2026-12-28에 승인했다. G1.3의 일정도 1월 12일 거래일까지 3일 늘렸다. 12월 29일 아침의 한 번(12월 28일 장)은 예약을 확인하는 예행이며 10거래일 집계에서 뺀다.
- **시각** — G1.6은 다음 날 07:30 KST에 `trial`을 한 번 돌린다. G1.3의 조사(22:15, 06:45 KST) 뒤다. PC가 잠들어 있었으면 깨어난 뒤 21:00 KST 전까지 돌리고, 그 뒤면 그날은 거른다.
- **한도** — 시작 전에 Codex 주간 한도를 읽어 85% 이상이면 건너뛴다. G1.3이 먼저다. 못 읽으면 그대로 돌린다.
- **기록** — `evaluation/g16/trial.jsonl`에 거래일, 회차, 코드 판본, 한도, 결과를 남긴다. `schedule.mjs status`로 본다.
- **끝** — 마지막 회차 뒤 예약이 스스로 지워진다. 먼저 멈추려면 `schedule.mjs remove`를 실행한다.

| 볼 것 | 재는 법 |
|---|---|
| 기업으로 답하나 | 기업명과 비교를 갖춘 글의 수 |
| 새로운가 | 상대에게 없는 기업, 갈래별 단독 발견 |
| 선제적인가 | 등록 전 21·63일 등락률, 이후 전문가 첫 언급까지의 시차. [비교 기준](g16-compare/criteria.ko.md) |
| 설득되나 | 출처를 가린 채 `interested`·`known`·`unconvinced` |
| 사실인가 | 원문에 없는 계약·수주를 사실로 쓴 문장 수. **전환의 유일한 필수 조건은 0건이다** |
| 비용 | 호출별 토큰과 시간 |

브리핑은 많아야 30건이므로 수익률 우위는 10일로 판정하지 않는다. 21·63거래일 결과는 후보 전체를 등록 때 고정한 대조 종목과 비교한다. 두 버전은 입력, 질문, 검색량, 추론 강도가 함께 달라 차이의 원인을 하나로 말할 수 없다.

**C의 추가 효과** — `trial`로 같은 회차 안에서 비교한다. 합격 기준은 두지 않는다.

| 비교 | 방법 | 답하는 질문 |
|---|---|---|
| A+B 대 A+B+C | A·B의 선택과 조사는 그대로 두고 글만 두 번 쓴다 | C가 브리핑과 시장 해석을 바꾸나 |
| C 대 A′ | 백지 탐색을 한 번 더 한 결과와 C의 후보를 나란히 센다 | 시장 자료 덕분인가, 한 번 더 찾은 덕분인가 |
| C 안의 단서 | 후보의 `link`로 무리·개별·괴리를 나눈다 | 어떤 단서가 쓸모 있나. 한 호출에서 함께 보므로 출처 기록일 뿐 인과는 아니다 |

볼 것은 단독 발견, 등록 전에 이미 오른 폭, 심층 조사와 브리핑까지 간 수, 사용자 반응, 21·63거래일 뒤 대조 종목 대비 수익률이다. **그럴듯한 연결을 찾았다는 것만으로 성공으로 세지 않는다.** 새로 찾은 후보의 결과로 본다. 같은 자료로도 글이 달라질 수 있으므로 한 회차의 차이를 효과로 단정하지 않는다.

C가 A′보다 나은 점이 없으면 주 1회로 줄이거나 B에 합친다. C2에서 나온 후보가 심층 조사까지 거의 못 가면 목록을 줄이고, C1이 놓친 분야를 찾으면 늘린다. 비교가 끝나면 `trial`을 지운다.

결과에 따라 고칠 곳은 다음과 같다. 백지 탐색이 G1.3과 같은 기업만 내면 탐색 질문과 출처를, 변화는 찾는데 기업이 없으면 기업 연결을, 후보는 좋은데 글이 약하면 비교 단계를 본다. 이야기 갈래만의 기여가 없으면 빈도를 줄인다.

## 6. 운영에 옮길 때

별도 승인 사항이다. 공개 화면 연결과 전문가 비교 연결은 하지 않았다. 예약은 비교 시험 동안만 있는 임시 예약이다. G1.3은 코드에 고정된 2027년 1월 12일 거래일에 끝나므로, 그 뒤의 운영은 비교 결과를 보고 정한다. 두 버전은 같은 Codex 구독 한도를 나눠 쓴다.
