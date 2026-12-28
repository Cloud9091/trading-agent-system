# 분석 운영 시스템 · 상세 변경안과 코드 구현계획

> **검증 기준 변경 · 2026-12-27**　[과거 실험 교훈과 현행 기준](lessons.ko.md). 2년 재생과 관련 구현 순서는 종료했다. 소수 사례로 능력을 분리해 시험하고, 유효한 변경을 새 운영 기록으로 확인한다. 아래 과거 시험 계획은 이력으로만 읽는다.

[개정안과 실행 순서](swing-revision.ko.md) · [과거 실험 교훈](lessons.ko.md) · [기존 D2 계획](d2-discovery-plan.ko.md)

경로는 개발 복제본 `discovery/hybrid/` 기준이다. 아래 함수·형식은 구현 제안이다. 기존 D2.2 결과를 보존하고 `swingNext`와 나란히 시험할 버전을 `swingReview`로 부른다. 이 설정을 운영에 켜지 않는다.

## A0 · 시간과 데이터 공급을 바꿔도 동일한 판단 경로

- `trial.mjs`는 현재 lab이면 discovery 단일 호출만 허용한다. `market.mjs`의 개발 기능도 lab 분기 안에 있다. `runtime/paths.mjs`의 measured는 next·replica에 한정되고 `ops/worker.mjs`는 lab 작업자를 막는다. lab을 강제로 켜거나 해제하는 방법으로는 정기 재현이 되지 않는다.
- `runtime/context.mjs` 신설. `createRuntime({clock, calendar, io, destination, profile})`로 판단 설정과 실행 위치를 분리한다. 기존 CLI는 기본 인자를 만드는 얇은 진입점으로 유지한다. 새 개발 실행은 격리된 루트가 없으면 시작하지 않는다. 부모와 자식 모두 같은 실험 ID·시계·설정 해시를 받으며 기존 lab의 외부 실행 차단을 유지한다.
- `trial.mjs → ops/worker.runSlot → ops/plan.decide → market.mjs / run.mjs / watch.mjs / expert.mjs` 흐름과 pulse를 보존한다. `ops/sessions.mjs` 신설로 정규장·단축장·비거래일·DST·세션 번호를 주입한다. 운영과 재생에 공통인 `wake(lane, runtime)`를 추출한다. 예약 생성·종료와 실제 발송은 외부 셸의 책임으로 남긴다.
- `market.mjs`의 scan→collect→enrich→prepareDecision→commit→delivered를 `market/cycle.mjs:runMarketCycle(ctx)`로 추출한다. 원래 lab과 신규 정기 개발판이 이를 호출하고 G1.3 원본은 손대지 않는다. 복구 키는 실험·전략·시각·입력·프롬프트·스키마 판본을 포함한다. 같은 날 raw 파일 하나로 다른 팔의 답을 공유하지 않는다.
- `market/followers.snapshot·expandPrices`, `market/expand.augment`, `runtime/universe.loadPanel`, `documents.verify`, `finance.checkCompany`에 동일한 시점별 읽기 계약을 전달한다. 장 마감 시각은 각 거래일 달력 기준으로 계산한다. `runtime/config·provider·codex·hosted`의 공급자 선택은 유지한다. 과거 검색을 격리할 수 없는 조합은 별도 미지원 처리하고 자동으로 다른 공급자나 현재 웹에 연결하지 않는다.

## A1 · 최초 가설과 두 기간의 이력

기존 `005.sql`의 case_links·case_versions·decisions·releases·deliveries·observations와 `006.sql`의 lead_events·relation_versions·field_observations·gap_results를 유지한다. `memory/journal.mjs`에서 신규 격리 프로필에만 005→006→007을 순서대로 적용한다. 야간 실험의 observations는 다른 구조다. 그 DB에 이관 SQL을 실행하지 않는다.

`memory/leads.recordProposals` 직후 최초 제안을 남긴다. 장전과 심층 `research.mjs` 첫 응답을 같은 함수로 연결한다. 첫 제안에는 link가 아직 없다. `proposalId`를 원천 사건 판본·공개/개인 범위·발행사 식별자 또는 임시 티커·제품·회차로 만들고 `memory/delivery.commit`에서 case link를 매핑한다. 재시도 키는 실제 재시도 시간이 아닌 원래 회차로 고정한다. 심층 작업이 장전 이후 끝나면 다음 정기 판단에만 쓰고 과거 발행본에 덧쓰지 않는다.

### 최소 자료 구조

```ts
type Horizon = "rotation" | "growth";
type ViewKey = { scope: "I" | "S" | "B" | "P"; proposalId: string; horizon: Horizon };
type Trigger = {
  expected: string;
  observable: string;
  dueFrom: string | null;
  dueTo: string | null;
  invalidIf: string;
  sourceIds: string[];
  timing: "announced" | "estimated" | "unknown";
};
type CompanyView = ViewKey & {
  change: string;
  customer: string;
  product: string;
  chain: string;
  whyOverlooked: string;
  pricedIn: string;
  remaining: string;
  capture: string;
  incumbent: string;
  scaleVsCompany: string;
  trigger: Trigger;
  alternativeReason: string;
  claimIds: string[];
};
type Review = ViewKey & {
  support: string[];
  counter: string;
  missing: string[];
  next: string;
  status: "supported" | "open" | "conflict" | "refuted" | "not_reviewed";
};
type Comparison = {
  left: string;
  right: string;
  horizon: Horizon;
  demandKey: string | null;
  relation: "compete" | "complement" | "parallel" | "uncertain";
  prefer: "left" | "right" | "unresolved";
  difference: string;
  reversal: string;
  refs: string[];
};
```

좌우는 같은 범위의 proposalId다. 공통 사건 설명은 한 번만 보관한다. 실제 역할·기간별 근거가 빈 값이면 미확인으로 남긴다. 기존 텍스트는 보존하고 없는 수치·일정을 생성하지 않는다.

| 저장 위치                           | 변경안과 고유 기준                                                                                                                                                                                                               |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `memory/007.sql` 신규 `claim_links` | `id, scope, fact_id, subject, horizon, kind, stance, seen_at, body`. 같은 사실·판본·대상·주장·방향의 반복을 제거한다. subject는 사건·경로·기업 제안을 구분한 ID다.                                                               |
| 같은 파일 `case_events`             | `id, scope, proposal_id, link, horizon, kind, known_at, recorded, prior, body`. 최초 제안과 link 연결, 촉매 변화·반증·검토 결과·대기 사유를 추가한다. link는 연결 전 null 허용. scope·link·horizon·recorded 인덱스를 둔다.       |
| `memory/cases.mjs`                  | `registerCase/asOf`와 기존 두 기간 판본을 사용한다. 의미 있는 근거·일정·반증 변화만 개정한다. 원문 재전재·조회만으로 만료를 연장하지 않는다. 별도 촉매는 별도 cycle과 부모 연결을 둔다.                                          |
| `memory/delivery.mjs`               | `input_sets`에는 잘린 입력과 자료 판본, `decisions.body`에는 전체 대안·비교·순위 사유와 판본을 담는다. `releases`에는 표시할 판단, `deliveries`에는 채널별 실제 성공·실패를 둔다. 기존 observations는 종목별 만기 예약 전용이다. |

`sourceAvailableAt ≤ cut`인 자료만 해당 판정에 허용한다. `observedAt`과 `recordedAt`은 별도로 저장한다. 시각이 불확실하면 유리하게 앞당기지 않는다. 조사 중 새로 발행된 정보는 다음 cut으로 넘긴다. 새 자료·검색 응답·검토 결과를 먼저 저장하고 `commit` 안에서 순수 판단과 원장 변경만 원자적으로 처리한다. 재실행은 이미 확정한 결정을 읽는다. 실제 화면 출력 성공이 없으면 최초 전달 시각은 비운다.

## A2 · 무엇이 확인됐는가

1. `documents.mjs`의 다운로드 보안과 원문 대조를 유지한다. `market/source-policy.mjs:sourcePolicy(url, issuer, purpose)` 하나를 `market/view.collect`, `market/discovery.enrich`, `research`, `market/gaps.researchGap`, `memory/recheck`에서 사용한다. 기관은 명시적 공식 호스트, 기업은 확인한 IR 주소, 배포망은 발표 주체와 원문을 별도 표시한다. 티커에 .com을 붙인 주소나 모든 정부·배포 도메인을 일괄 신뢰하지 않는다. 리디렉션도 기존 안전 검사를 거친다.
2. `documents.match`는 문구 위치만 판정한다. `market/claims.mjs:bindClaims`에서 `event / path / company / catalyst`와 `supports / contradicts / context`를 매핑한다. 같은 기사 속 다른 문장을 보존하도록 URL 하나가 아닌 문서 판본·위치·문구로 중복을 제거한다. 동일 원천 재배포는 독립 원천 수에 한 번만 넣는다.
3. `market/verification.assessEvidence`의 어떤 인용 하나라도 일치하면 quote가 되는 구조와 `swing-next`의 supported 판정을 분리한다. 사건만 확인된 후보는 조건부로 살려 두며, 기업·제품·관계가 맞는 인용만 해당 연결의 근거로 쓴다. 상충하면 상충한 주장만 재검토한다. `market/decision.prepareDecision`의 URL→단일 digest도 문구별 ID 목록으로 바꾼다.
4. 확인 실패 사유를 미수집, 당시 미공개, 허용 범위 밖, 본문 미일치, 발표 주체 미상, 연결 근거 없음으로 구별한다. 검색 실패와 무관한 자료는 기업 반증이 아니다.

## A3 · 같은 모델 호출에서 기업별 반론 받기

- `market/scan.mjs`의 `nextDiscoverySchema`, `prompts/companies-next.ko.md`와 `contracts.ts·search.mjs`의 심층 응답에 버전별 확장을 둔다. 기존 change·remaining·advantage·fragility·pricedIn·blocker·decisiveQuestion을 재사용한다. `market/discovery.enrich`의 기업별 자료와 `research.mjs`의 최초 가설을 같은 형식으로 변환한다.
- 필요한 질문은 “무엇이 달라졌나, 왜 아직 외면받나, 누가 지출하거나 채택하나, 이미 확보한 경쟁사가 있나, 회사 전체 기대를 바꿀 만큼 큰가, 시장이 언제 알아차릴까, 무엇이 반대 증거인가”다. 증거가 없으면 규모 미상으로 둔다. 적자·초기 기술은 실증과 확산, 흑자 전환은 비용·수요 변화, 수급 회복은 매도 물량 및 사업 훼손 여부로 본다. 단일 재무 점수는 두지 않는다.
- `review.packet`에는 회사마다 역할·제품·전파 조건·두 기간·근거 ID·반증을 넣는다. 최초 작성자의 선호와 미래 수익은 전달하지 않는다. `critique`의 기존 한 번의 요청에서 사건 반론과 `Review[]`를 함께 돌려받는다. `research.mjs`는 모든 claims와 공통 next를 전 회사에 복사하지 않는다. `companyReview`는 정확히 일치하는 기업·기간의 독립 응답만 independent로 표시한다. 잘못된 ID, 누락, 예산 보류는 해당 기업만 not_reviewed다.
- **장전 D2.2는 현재 `companyReview(x)`로 자체 반론만 남긴다.** 장전 전 종목에 신규 독립 호출을 붙이지 않는다. 기존 심층 슬롯에서 선호가 갈릴 그룹의 미해결 질문을 먼저 조사하고 다음 판정에 연결한다. 심층 전에는 ‘자체 반론’, 검토 후에는 ‘별도 검토’로 구분한다. `memory/watch.seed`의 사건 등급은 기존 산업 추적용으로만 유지한다.

## A4 · 선제 발굴과 우선순위

`strategies/index.mjs`에 선택 프로필을 추가한다. `strategies/compare.mjs`의 demandKey와 compareEvent를 버전별로 확장하고 `strategies/swing-review.mjs`에서 기존 rankFields·assess·상단 구성 함수를 공유한다. 기존 `swingNext`의 결과는 수정하지 않는다. 각 전략은 같은 불변 입력만 받는다.

1. 산업 전망을 고르기 전에 명부 밖 발굴·티커 없는 경로·독립 기업 촉매도 저장한다. `market/discovery.screening`의 영어 단어·티커 조건은 보조 질문에만 쓴다. 전체 탐색의 입구로 확대하지 않는다.
2. 같은 고객·사업·지출·기간에서 한 업체의 채택이 다른 업체 몫을 줄일 때만 경쟁이다. 같은 사건의 위성 서비스와 발사 서비스, 배터리와 시스템 통합은 각기 별도 기회일 수 있다. 고객이 불명확하면 잠정 관계로 남긴다. 같은 티커의 다른 제품을 티커 하나로 합치지 않는다.
3. 순환과 성장 기간별로 먼저 확인될 촉매, 이미 반영된 기대와 남은 변화, 수혜를 실제로 가져갈 수 있는 이유를 양쪽에 동일하게 묻는다. 차이를 설명하는 유효 근거·반대 설명·뒤집힐 조건이 있으면 선호를 정한다. 서로 모순되거나 순환하면 unresolved다. 대안이 없으면 단독 후보로만 평가한다.
4. 현행은 비교 선호가 가중치 배열에서 분야·경로·가격·시점 뒤다. 새 안은 **같은 경쟁 묶음 안에서 먼저 대안을 고른 뒤** 독립 기회끼리 기존 분야·기업 순위를 적용한다. 무승부는 공동 관찰로 남기고 표시 순서가 필요하면 기존 순위를 쓰되 승자로 기록하지 않는다. 경쟁이 아닌 두 경로는 동시 표시 가능하다.
5. 기업·제품 연결에 최소한의 구체적 단서와 다음 관찰 조건은 있으나 주문이 미확인인 후보도 조건부 상단에 올릴 수 있다. 사건 외 연결 단서가 전혀 없으면 탐색 대기다. 자료 공백·급등·적자 하나만으로 삭제하지 않는다. 강한 기존 종목은 최초 발굴과 별도로 재점화 근거를 본다. 새 규칙은 `swing.assess`의 사유를 구조화해 각 전략이 해석한다. 기존 사유 문자열로 다음 업무를 고르지 않는다.
6. 상단 3·내부 10·다음 분야 최대 2, 한 종목 한 카드, 공통 위험 표시와 빈자리 허용을 유지한다. 성장 전망은 별도 우선순위로 보여 주며 단기 약화를 장기 기각으로 전파하지 않는다.

## A5 · 후속 조사와 판단 개정

| 계기                                                | 동작                                                                                                                                                                                                         |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 새 공시·제품 검증·고객사·경쟁사 발표·정정·일정 변경 | `market/signals.routeReviews`와 `market/calendar`가 영향받는 연결만 깨운다. 시각이 확인된 새 자료를 우선한다. 새 사건이면 별도 촉매로 연결한다.                                                              |
| 최초 제안 이후 1·3·5번째 거래일 마감                | `market/attention`의 분야 관측과 기업 상대가격·거래 참여를 코드로 갱신한다. 이전 5일 가격과 발굴 후 5일을 구분한다. 첫 5일 우위는 실험 설정에서만 후속 조사 동순위 조정에 쓴다. 매번 모델을 호출하지 않는다. |
| 기한 도래, 21·63일 및 장기 126·252일                | 사업 진행·예상 시점·반증을 검토한다. 자동 시세 만기 계산과 모델 재조사를 분리한다. 최초 기한과 변경한 기한을 모두 남긴다. 종료한 가설도 평가 예약은 유지한다.                                                |

`market/verification.chooseFollowup`은 인용 일치만으로 질문을 닫지 않는다. `market/gaps.researchGap`과 `memory/recheck.recheck`는 공통 `market/followup.mjs:planFollowup`을 쓴다. 기존 IR 외 고객사·경쟁사·규제기관·정책·수급·독립 보도까지 해당 질문에 맞게 조회한다. 핵심 질문과 마지막 확인 시각을 전달한다. 반환은 지지·반박·혼합·새 자료 없음·조회 불가·보류다. 기존 검증된 본문 판정 경로를 거쳐야 이력이 바뀐다.

`ops/plan.decide`에서 긴급 위험 재검토와 기존 신규 조사 기회를 보존한다. 기존 심층·공개 gap 중 같은 질문은 하나로 묶고 미해결 기간을 고려해 순환한다. `market.mjs` 끝에서 임의로 gap을 추가 실행하는 실험 경로는 정기 프로필에서 끈다. `ops/plan.budget`은 현재 search 또는 counter 한 번이면 심층 사용으로 센다. 작업 ID·슬롯과 토큰을 따로 계상해 한 조사 안의 반론을 별도 슬롯으로 소비하지 않는다. 기본 설정은 하루 시장 조사 1회, 같은 심층 작업 안에서 검색 최대 2회와 반론 최대 1회다. measured 여부가 총량 상한을 우회하는 현재 실험 분기는 새 프로필에 복사하지 않는다. 실험 위치와 예산 정책을 따로 설정한다. `memory/journal.charge·settle`, `market/gaps`의 당일 호출 검사도 동일한 작업 기준을 사용한다. 과거 예산·중단 기록은 보존한다.

## A6 · 화면과 개인 판단

`dashboard/opportunities.mjs·view.mjs`에는 “핵심 변화 / 다음 분야 / 기업과 대안의 차이 / 다음 확인일 / 틀릴 조건 / 위험” 순으로 요약한다. 가설 보류와 가격 경고는 별도다. 상세에서 근거 범위·첫 관찰·변경 이유·빠진 자료·두 기간을 펼친다. 기대 소진, 관심 이동, 공급 충격은 재검토 사유다. 고정 PSR 매도선이나 자동 매도 지시는 두지 않는다.

`experts/operation·analysis·deep·follow`의 기존 기록과 `experts/comparison.mjs` 신규 변환을 사용한다. 독립 I의 후보·순위·시각을 먼저 확정하고 사적 증거는 별도 저장소에서 S만 변경한다. 같은 자료와 시점의 전문가 제외 B·포함 P는 별도 비교 작업이다. `strategies/index.profile`에서 현재 강제로 꺼 둔 옵션은 개인 전용 실행에서만 명시적으로 활성화한다. 공개 작업의 검색어·큐·캐시·이전 순위에 개인 이력을 넣지 않는다. `dashboard/public·pages`의 허용 필드는 유지하고 시험은 로컬 출력으로 끝낸다.

## 개발 완료를 확인할 예

- `d2.test.mjs·ecosystem.test.mjs` 확장. 같은 기사에 경쟁과 보완이 동시에 있고 다른 제품도 등장하는 경우, 직접 참여 제품과 미배정 물량, 공통 기사 한 개와 기업 근거 두 개를 구별한다.
- 신규 `company-review.test.mjs`. 두 기업의 반론을 서로 바꾸거나 한 곳을 누락한 응답, 적자기업의 실증, 락업 종료와 실제 경쟁력 악화, 유료화 전 단계의 조건부 상단을 시험한다.
- `memory.test.mjs·trial.test.mjs` 확장. 일정 연기와 순환 약화·성장 유지, 독립 촉매, 재시작 중복, 과거 조회, 심층 슬롯 소진과 다음 날 재개를 확인한다.
- `experts.test.mjs·dashboard.test.mjs·pages.test.mjs`에서 개인 전용 기업이나 질문이 공개 재실행과 결과에 섞이지 않는지 검사한다. 예시의 과거 승자나 가격을 정책과 프롬프트에 고정하지 않는다.
