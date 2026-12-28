# D2 개선 구현 계획 · 산업 생태계와 시장 관심 전파

> **검증 기준 변경 · 2026-12-27**　[과거 실험 교훈과 현행 기준](lessons.ko.md). 2년 재생과 관련 구현 순서는 종료했다. 소수 사례로 능력을 분리해 시험하고, 유효한 변경을 새 운영 기록으로 확인한다. 아래 과거 시험 계획은 이력으로만 읽는다.

**G1.4 개정 3 · 설계 기준**　개발 브랜치 `dev/g14-d2`의 실행 코드 기준은 `7a92147`이다. 이 문서는 직전 계획 `7ba0fae`를 대체한다. 아래는 실험 전 계획이다. 구현한 범위와 남은 제약은 [실험 결과](d2-next-results.ko.md)를 따른다. [전체 설계](architecture.ko.md) · [상세설계 §4~5](design.ko.md) · [D0~D6 및 평가 규약](implementation.ko.md) · [이전 시험 규칙](lessons.ko.md)

**목표는 상승장에서 시장의 관심이 곧 옮겨갈 회사와 그 이유를 남보다 먼저 보여주는 것이다.** 1~3개월에 관심이 옮겨갈 근거와 3~12개월에 사업이 커질 조건을 따로 판단한다. 실적 흑자, 시가총액, 차트 돌파를 일괄 진입 조건으로 두지 않는다. 시장 국면과 충격은 참고 신호로 유지한다.

## 1. 무엇을 고쳐야 하는가

지난 2년의 재생 자료 중 판단 당시에 상승·과열로 분류한 52주를 사용했다. 숫자는 해당 주에 제시된 후보 중 21거래일 뒤 새 강세주가 한 곳 이상 있었던 주 수다. 각 경로의 원래 순서로 자른 결과이며 AI 최종 순위와 구별한다.

| 후보 출처              | 앞 7곳 | 앞 3곳 | 앞 7곳 중 중소형주 노출 |
| ---------------------- | ------ | ------ | ----------------------- |
| 기존 시뮬레이터 후속주 | 18주   | 10주   | 111/364건               |
| 고정 테마 후발주       | 18주   | 11주   | 6/361건                 |
| 당시 세부 업종 후발주  | 26주   | 11주   | 110/364건               |

- 두 후발주 경로가 함께 맞힌 주는 12주, 세부 업종만 14주, 고정 테마만 6주였다. 고정 테마를 유지하고 서로 다른 단서를 합친다. 합집합 32주는 사후에 어느 쪽이든 맞힌 주의 수다. 후보 수를 제한한 혼합 전략의 기대 성과로 쓰지 않는다.
- 세부 업종에서 7곳 중 적중한 26주 중 15주는 4~7번째 기업에만 기회가 있었다. 선두의 과거 상승률 순서대로 회사를 줄이는 방식부터 재검토한다. 7곳을 3곳으로 압축하면 무작위로 골라도 포착률이 줄므로 같은 수의 무작위·기존 순위와 겨룬다.
- 별도 익명 AI 비교 5쌍에서 전체 입력 140건 중 10건이 적중했다. D2가 제안한 15건과 상단 6건 모두 21일 적중은 0건이었다. 제품 공백으로 제외한 후보에서 5일·63일 적중이 각 1건 있었지만 21일 실패는 최초 선정부터 발생했다. 익명 자료에 제품·계약 원문이 부족했고 시점도 2025년에 집중됐다. 이 자료로 실제 웹 조사 성능을 단정하지 않는다.
- 재집계는 로컬 `evaluation/d2/ab/picks.csv`에서 `bull=1, n=21, freshwin=1`로 거른 뒤 `arm`별 `day` 집합을 대조했다. [탐색 단계 재생](lessons.ko.md)과 [AI 선택 재생](lessons.ko.md)은 별개의 실험이다.

## 2. 실행 흐름과 기존 코드의 경계

**먼저 예측하고 평가할 대상은 어느 분야의 관심이 다음에 바뀔지다.** 단서 확대는 그 경로의 공백을 채우고, 기업 선별은 수혜 가능성을 비교한다. 검증은 각각의 연결을 바꿀 증거를 찾는다. [산업별 상태와 가상 재생](design.ko.md#4-산업-생태계-탐색과-시장-관심의-이동)을 기준으로 한다.

```text
당시 공개 관측 + 독립 기억 → 기대와 실제가 달라진 사건 및 기존 경로 변경
  → 기존 가지의 다음 병목·파생 분야·대안·새 사건을 한 번의 시장 조사에서 제안
  → 최초 관계·기업 제안 보존 → 실제 근거와 당시 분야 관측 대조
  → 현재 주도·다음 분야 전망 0~2개 + 독립적인 기업 촉매
  → 경로별 기업 비교 → 기회·조사 대기·기각 → 내부 10사 / 상단 3사
  → 실제 노출 및 실패 기록 → 새 근거가 바뀐 가지를 다음 회차에 재개
```

한 회차의 목표 구조는 이렇다. 당일 처음 발견된 분야도 즉시 평가할 수 있지만 당시 확보한 근거가 없으면 질문으로 남긴다. 후보를 먼저 고르고 뒤늦게 그 회사를 정당화하는 산업 설명을 만들지 않는다.

- [market.mjs](../../discovery/hybrid/market.mjs)의 실험 경로에서만 연결한다. 기존 G1.3 운영·예약·Pages, 주문, X 수집 주기는 건드리지 않는다. 별도 상시 에이전트도 추가하지 않는다.
- [전략 등록부](../../discovery/hybrid/strategies/index.mjs)의 기존 `swing`을 대조군으로 남기고 `swingNext`를 추가한다. `event / follower / revival`은 발굴 이유다. 산업 명부와 기사는 단서가 들어온 위치이므로 두 설정을 분리한다.
- 신규 설정은 아래처럼 실험 폴더의 `discovery`에만 넣는다. 숫자는 초기 비교용 상한이다. 후보 수를 채우기 위한 할당량으로 사용하지 않는다. 설정이 없으면 기존 경로를 그대로 쓴다.

```json
{
  "discovery": {
    "strategies": ["swingNext", "swing"],
    "routes": ["event", "follower", "revival"],
    "discoveryPlan": {
      "sources": ["theme", "industry", "publicEvent", "recheck"],
      "ecosystem": {
        "enabled": true,
        "extensionsPerPath": 2,
        "newEdgesPerRun": 12,
        "fieldSlots": 2
      },
      "peerHints": 7,
      "newsHints": 12,
      "reviewBatches": 1
    }
  }
}
```

`profile()`은 현재 첫 성공 전략을 선택한다. 신규 `discoveryPlan`을 `plan`에 복사해 버전과 함께 고정하고, `swingNext`를 선택한 실험에서만 새 조사 계약을 사용한다. 같은 호출에서 함께 실행한 `swing`은 새 입력을 받은 참고 결과다. 공정한 구판 비교에는 기존 설정·입력 생성 경로를 따로 실행한다. 실험에서는 기본 전략 실패 시 대체 실행을 별도 기록하고 신전략 성공으로 세지 않는다. 공급자 전환은 기존 `runtime/provider.mjs`를 통한다. 공개 입력 지문, 전략 버전·설정, 프롬프트·스키마 지문, 공급자·모델과 기준 시각을 실험 ID에 묶는다.

### 2.1 실행 코드에서 확인한 제약과 교체 범위

| 현재 코드                                                                                                             | 변경 계획                                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prompts/market.ko.md`의 대표 기회 1개, `market/scan.mjs`의 문자열 chain, `contracts.ts`의 2차 경로 한 가지           | 기존 출력은 G1.3과 구판 재생에 둔다. 실험 응답에 여러 관계와 미해결 질문을 추가하고 대표 기회는 요약용으로만 쓴다.                                             |
| `specs/investing/policy.ts`의 `pathsFrom()`은 주어진 간선에서 2~3단계 경로를 열거한다                                 | G0 순환 방지와 `affected()`를 회귀 기준으로 쓴다. 직접 수혜 1단계와 여러 회차 누적 경로, 방향·조건·시점별 판본은 별도 계산한다.                                |
| `market/signals.mjs`의 `topicsFor()` 및 `routeReviews()`는 기존 주제와 revisions가 있는 회사 경로를 중심으로 작동한다 | 기존 위험 처리를 유지하고 티커 없는 산업과 동적 분야를 새 탐색 입력에도 전달한다. 기존 `deep` 작업에 회사 없는 경로를 억지로 넣지 않는다.                      |
| `market/view.mjs`의 `actions()`는 정정·철회를 새 조사로 만들지 않는다                                                 | `storeSignals()`가 반환한 변경 ID를 근거별로 역조회한다. 원 발표와 연결되지 않은 제삼자 반론은 대체 근거로 따로 남긴다.                                        |
| `runtime/capture.py`는 종가만 저장하고 `screening()`은 최근 7일·일부 키워드·종목 태그 중심이다                        | 장기 비교용 거래량과 정정 시각을 별도 판본으로 확보한다. 관심 집계는 필터 이전의 공개 자료로 계산한다. 모델이 스스로 찾은 기사 수를 시장 관심으로 세지 않는다. |
| `strategies/swing.mjs`의 `events.has(x.cycle)`은 같은 주기의 두 번째 회사를 밀어낸다                                  | 구판을 보존한다. 새 전략은 서로 경쟁하는 구매 기회 단위로 대표를 고른 뒤 공통 노출을 표시한다.                                                                 |

### 2.2 코드 계약과 실행 주체

신규 파일은 `discovery/hybrid/` 기준이다. 아래 타입은 저장·계산 계약의 핵심 필드다. 모델에는 자체 ID 발급, 시세 판정, 데이터베이스 쓰기 권한을 주지 않는다. 모델의 임시 참조를 정규화할 때 원본을 찾지 못하면 관계를 보류한다.

```ts
type Relation = {
  root: string;
  from: string;
  to: string;
  kind: "adoption" | "demand" | "constraint" | "substitute" | "supply" | "displace";
  sign: "positive" | "negative" | "uncertain";
  buyer: string | null;
  spend: string | null;
  condition: string;
  counter: string;
  next: string;
  due: string | null;
  horizon: "rotation" | "growth";
  refs: string[];
};
type FieldCall = {
  field: string;
  pathVersions: string[][];
  asOf: string;
  observationId: string;
  basketVersion: string | null;
  horizon: "rotation" | "growth";
  expected: "early" | "spread" | "lead" | "revival";
  whyNext: string;
  alternative: string;
  invalid: string;
  targetSessions: 5 | 21 | 63 | 126 | 252;
  checkBy: string;
};
```

| 책임        | 파일과 제안 함수                                                                             | 입력과 출력                                                                                                                                                                  |
| ----------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 사건과 관계 | 신규 `market/ecosystem.mjs`의 `normalizeRelations()`, `affectedPaths()`, `planExpansion()`   | 사건·과거 관계·변경 근거에서 새 관계, 영향을 받은 경로, 다음 질문을 만든다. 조회·저장은 호출자가 담당한다.                                                                   |
| 영속 기록   | 신규 `memory/ecosystem.mjs`의 `graphAt()`, `appendRevision()`, `saveObservation()`           | 기준 시점에 유효한 노드·관계·근거와 관측을 읽고 변경분을 추가한다.                                                                                                           |
| 관측        | 신규 `market/attention.mjs`의 `observeField()`, `transition()`                               | 시점별 표본·공개 기사·일봉과 이전 상태로 관심 단계, 통계와 결측 사유를 계산한다.                                                                                             |
| 조사        | `market/scan.mjs`, 신규 `prompts/companies-next.ko.md`, `market/discovery.mjs`               | `nextDiscoverySchema`에서 기존 기업 출력과 함께 `roots[], nodes[], relations[], leads[], comparisons[], fieldIdeas[]`를 받는다. 근거·대안·반증을 시장 조사 한 번에 요청한다. |
| 순위        | 신규 `strategies/rotation.mjs`의 `rankFields()`, `strategies/swing-next.mjs`의 `swingNext()` | 같은 관측에서 현재 주도, 다음 분야 전망과 경쟁 설명을 먼저 만든다. 기업별 증거를 함께 읽어 상단을 만든다.                                                                    |
| 출력과 검증 | `dashboard/opportunities.mjs`, 신규 `evaluation/d2/compare/`                                 | 전망·관측·업데이트의 차이, 기업 선택과 미선정 사유를 보여 주고 만기 이후 별도로 평가한다.                                                                                    |

### 2.3 재귀적 탐색을 제한된 비용으로 지속하는 방법

1. `graphAt(db, scope, inputCut)`은 직전의 유효한 관계와 보류 질문을 반환한다. 모든 과거 원문 대신 직전 경로·신규 사실·직접 반례와 아직 비어 있는 연결만 요약한다. 고정된 산업 목록은 힌트로 쓴다. 이름만 비슷한 분야는 자동 병합하지 않는다.
2. `planExpansion()`은 철회·임박한 확인일, 새 병목과 미탐색 가지, 오래 대기한 질문을 비교한다. 같은 사건의 깊은 가지 하나가 예산을 소진하지 않도록 사건 간, 같은 사건 안의 서로 다른 가지 간에 순서를 돌린다. 기존 후보 재검토 중에도 새로운 사건을 탐색한다.
3. 조사 요청은 각 도착점마다 ‘도입이 늘면 무엇이 더 필요해지는가, 무엇이 줄어드는가, 누가 언제 지출할 수 있는가, 어떤 대안이 이 수요를 없애는가’를 적용한다. 첫 실험에서 **경로당 새 연결 2단계, 회차 전체 새 관계 12개**까지 한 응답에서 제안한다. 이미 발견한 부분을 읽고 다음 회차에서 그 끝부터 확장한다. 영구 깊이 제한이나 연결마다 별도의 모델 호출은 없다. 기존 근거 철회는 신규 관계 상한과 분리한다.
4. `normalizeRelations()`는 같은 경로 안의 반복 방문을 중단한다. 서로 다른 경로에서 동일한 병목에 도달한 경우 노드는 합치고 경로는 보존한다. 이미 알려진 대상이라도 다른 원인과 시기의 독립 증거는 받는다. 긍정·부정 부호를 단순 곱해 경제 효과를 확정하지 않는다.
5. 확인 질문에 새로 답할 수 없거나 유효 기한이 지났으면 대기·만료로 남긴다. 사용량 한도에 닿은 질문은 커서와 마지막 근거를 보존한다. 새 근거·기한 도래·사업 변화에만 재개하며 기존 질문의 단순 반복은 같은 작업으로 합친다.
6. `affectedPaths()`는 개정된 근거 → 직접 연결 → 의존 경로 → 해당 분야·회사·기간 순으로 영향 범위를 찾는다. 필수 연결이 깨진 경로만 보류한다. 같은 수혜로 연결되는 다른 경로는 다시 계산하고, 독립적인 새 증거가 있으면 유지한다. 전체 산업의 가격 관측은 지우지 않는다.

### 2.4 시장 관측과 예측의 분리

- `runtime/capture.py`의 고정 시험 자료는 그대로 둔다. `runtime/universe.mjs`에 `loadPanel(cut, version)`을 두고 표본별 구성원과 원천별 일봉·자료 버전을 읽는다. `market/followers.mjs`의 현재 파일 허용 목록에 임의 경로를 허용하지 않는다. 새 명부·거래량은 전용 명세와 해시로 검증한다.
- `market/attention.mjs`의 `mapToField(item, dictionaryAtCut)`는 기사 태그·기업 ID와 당시 확인된 제품명·별칭을 대조해 분야, 근거 위치, 방향, 판정 불가 사유를 남긴다. 여러 분야에 해당하면 각 분야에는 한 번, 전체 원천에는 한 번 센다. 티커 하나로 복수 사업을 구별할 수 없으면 특정 제품 관심으로 넣지 않는다. 검색용 사전도 판본화한다. 새 별칭으로 확보한 과거 보도 통계는 현재 시점의 보조 비교에만 쓰고 과거의 최초 포착 시각을 고치지 않는다.
- `observeField()`는 거래일별로 동일 출처 수집 범위에서 원천을 중복 제거한다. 한 보도자료의 재전송과 경로별 중복 티커는 한 번만 센다. 해당 분야 원천 건수와 전체 건수의 5일 합계 비율을 직전 20일과 비교한다. 장후 자료는 다음 정규 세션에 귀속한다. 출처 변경·관측 누락·0분모는 명시한다. 부정·혼합·분류 불명 기사는 관심량과 방향을 따로 저장한다.
- 거래대금은 거래 당시 가격과 거래량의 일관된 조합을 사용한다. 수익률용 소급 조정 종가와 무조정 거래량을 자동으로 곱하지 않는다. 기본 실험은 현재와 직전 창의 공통 유효 기업만 쓰고 표본 수와 제외 사유를 출력한다. 선두를 뺀 결과가 뒤집히면 ‘대표주 집중’으로 표시한다.
- `transition()`은 [상세설계 §4.2](design.ko.md)의 규칙을 적용한다. 분야 자료에 새 신호가 생겨도 연결 근거가 없다면 독립적 시장 변화로 보존한다. 모델이 예측한 분야만 관측하면 놓친 기회를 계산할 수 없으므로 동결 명부의 다른 분야에도 같은 계산을 적용한다.
- `tracePropagation(pathVersions, history, cut)`은 사건 이후 같은 관심 주기의 원천 증가·거래 확산·주도 진입별 최초 세션을 모은다. 도착 분야 세션에서 출발 분야 세션을 뺀 거래일 차이가 양수면 순방향, 0이면 동시, 음수면 역순이다. 이미 반응한 분야는 선반영, 한쪽이 없거나 중간 공백이 있으면 시차 미확인이다. 같은 원천·겹치는 회사 제외 후 뒤집히면 대안 설명을 표시한다. 한 가지가 아직 반응 전이어도 다른 가지를 계속 관측한다.
- `rankFields()`는 직접 반증·이미 주도·근거 공백을 따로 분류한다. 남은 후보는 새로 바뀐 전파 조건, 실제 공급·대체 여지, 현재 관심·가격과의 차이, 다음 확인 사건 순으로 비교한다. 근거 참조가 없는 우위나 자료가 없다는 이유로 주는 보너스는 없다. 동일 근거의 여러 표현은 같은 경로로 묶는다. 동점이면 원인·고객이 덜 겹치는 쪽, 최초 기록, 고정 ID 순이다. 각 상위 후보에 가장 가까운 대안과 이기는 조건을 함께 남긴다.
- 지금 단계와 다음 전망은 구분한다. `FieldCall`의 단기 주도 예상은 매일 전망 중 지정 회차에 별도 채점한다. 이미 주도한 분야의 지속 전망과 아직 뜨지 않은 분야의 예측을 혼합하지 않는다. 개별 연결을 확인할 수 없어도 당시 미제안·판정 불가 사유를 기록한다.

## 3. 탐색 범위 확대

### 3.1 당시 명부와 시세

신규 경로는 모두 `discovery/hybrid/` 기준이다.

| 파일                                           | 변경할 함수와 책임                                                                                                                                                              |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 신규 `market/universe.mjs`                     | `universeAt(cut, source)`가 시점별 종목·발행사·주식 종류·업종과 자료 범위를 반환한다. `industryGroups(members)`는 기존 `followers()`가 읽을 수 있는 비교군을 만든다.            |
| 신규 `runtime/universe.mjs`                    | `refreshUniverse(io, cursor, budget)`가 명부 변경과 미분류 종목을 순차 보충한다. 입력은 로컬 전용으로 저장하고 중단한 페이지부터 재개한다.                                      |
| `market/followers.mjs`                         | `snapshot()`에서 명부 버전과 시세 기준을 함께 고정한다. `relative()`를 재사용한다. `followers()` 원본을 보존하고 `peerCandidates()`는 같은 업종의 선두와 대안 여러 곳을 남긴다. |
| `market/discovery.mjs`, `market/questions.mjs` | `prepareScan()`에서 시세 보충 후 단서를 한 번 합친다. `scanContext()`의 선두 순서 상위 7곳 절단을 교체한다. `comparison()`은 복수 업종 중 해당 경로의 `groupId`를 사용한다.     |
| `market/signals.mjs`, 신규 `market/leads.mjs`  | `collectLeads(snapshot, past, plan)`가 테마·업종·공개 사건·재점화 단서를 결합한다. `selectHints()`가 중복 기업과 같은 고객 노출을 줄이고 보류된 단서도 기록한다.                |

**실시간 자료**　저장소의 [TauricClient](../../src/data/tauric/client.ts)에 있는 `instruments()`의 커서, `profile()`의 세부 업종, `quotes()`의 최대 50개 묶음, 개별 `history()`를 우선 시험한다. 먼저 실제 계정에서 호출 가능 여부·분류 결측·시세 기준·비용을 소량 확인한다. 일괄 시세는 변화 감지용이다. 종가·거래량 비교에는 동일 조정 기준의 확정 일봉을 사용한다. 기존 Yahoo 일봉과 다른 가격 기준을 한 수익률에 섞지 않는다. 시가총액·적자 상태를 알 수 없으면 미분류로 집계한다.

명부는 첫 구축 후 주간 변경분과 신규 기사 기업을 보충한다. 확정 일봉은 과거 64봉과 거래대금 계산에 필요한 거래량을 재사용하고 빠진 기간만 채운다. 모든 종목에 매일 개별 조회를 반복하지 않는다. 비교군의 최신 확정 봉이 부족하면 해당 범위와 기준일을 표시한다. 현재 `expandPrices()`의 24종목 제한은 기사 보충용으로만 둔다. 광범위한 시세 확보가 어렵다면 확보된 업종과 공개 사건 경로부터 진행하며 이를 전체 시장으로 표시하지 않는다.

**과거 재생**　당시 `orders.jsonl`의 `week.companies`와 시점 이전 테이프를 사용한다. 오늘 조회한 회사 분류나 생존 명부로 과거를 채우지 않는다. 완전한 과거 분류를 확인할 수 없는 경우 별도 민감도 분석으로 표시한다. 종목당 당시 내부 ID, 유효 기간, 처음 확보한 시간, 자료 버전을 보존한다.

### 3.2 한정된 조사 기회를 배분하는 규칙

1. 고정 테마와 세부 업종 안에서 선두와의 5·21·63일 격차, 본인 제외 동종 평균, 시장 대비 변화, 거래대금 변화를 구한다. 4개사 이상 업종을 과거 실험과 같은 시작점으로 두되 희소 업종과 신규 상장사는 사건 경로를 열어 둔다.
2. 시장이 관심을 보인 사건에서 누가 돈을 쓰고 어떤 제품·능력이 부족해지는지 먼저 묻는다. 다른 산업 공급사와 명부 밖 회사도 찾는다. `screening()`의 키워드 밖에 있는 사건과 티커 없는 기사는 산업 질문으로 남긴다. 기사 원문에서 본 기업과 기사에 붙은 태그를 분리한다.
3. `questions()`의 단순 제목 유사도 병합에 발행사·사건·발표일을 더한다. 거래소 표기 Nasdaq을 NDAQ로, 동명 회사를 CELH로 붙였던 과거 시험용 변환 오류를 회귀 시험에 넣는다. 미해결 이름은 임의 티커로 바꾸지 않는다.
4. 각각의 경로에서 새 촉매, 해당 기업의 수혜 가능성, 관심 확산 전 단계, 기존 조사와 달라진 사실을 비교한다. 같은 종목의 같은 전제는 하나로 묶고 근거 경로를 모두 보존한다. 경로별 후보를 번갈아 검토하고 중복·같은 고객은 동점일 때 뒤로 보낸다. 한 경로가 비면 다른 경로에 여유를 준다. 7개 후발주 단서와 12개 기사라는 기존 입력 예산부터 비교한다. 모델이 별도로 찾은 기업도 동일하게 평가한다.
5. 후보가 적어도 질문 자체가 중요한 경우를 위해 기존 가설의 최근 24행 절단을 바꾼다. 철회·정정, 확인 기한, 새 고객과 직접 연결된 가설을 먼저 읽고, 동일 가설의 두 기간은 한 줄로 묶는다. 급락이나 거래량 감소만 있으면 반등을 추정하지 않는다.

## 4. 기업 선별 능력 강화

### 4.1 어떤 회사가 먼저 움직일지 비교한다

현재 [swing.mjs](../../discovery/hybrid/strategies/swing.mjs)의 `assess()`는 `change`와 `remaining`을 필수로 요구하고 등급에서도 존재 여부를 본다. 이 항목은 통과한 후보끼리 차이가 거의 없다. `advantage`도 글자 존재 여부이고 제목 일치와 본문 일치가 같은 칸에 들어간다. 장기 주장이 살아 있어도 단기 약화가 기업 전체를 가릴 수 있다.

[scan.mjs](../../discovery/hybrid/market/scan.mjs)의 기존 `company`와 `discoverySchema`는 재생용으로 유지한다. 실험용 `nextDiscoverySchema`와 신규 `prompts/companies-next.ko.md`에서 한 번의 조사로 아래 비교를 받아낸다. 모델이 관심을 가진 사건별로 실제 경쟁 대안이 있을 때만 비교한다. 증거가 없으면 유보할 수 있다.

| 가설                 | 어떤 사실로 경쟁사를 앞서는가                                           | 수혜를 가로막는 반례                                                 |
| -------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 선두에서 후발로 확산 | 구매 주체와 병목, 대체 가능한 제품, 인증·공급 시차, 첫 추가 주문 가능성 | 독점 계약, 고객의 자체 조달, 효율 향상으로 수요 상쇄                 |
| 적자 축소·소형 성장  | 시연에서 실사용, 유료 채택, 단위당 비용 개선, 공급 가능 시점            | 무료 실증만 반복, 현금 소진과 희석, 단일 고객 의존                   |
| 수급 정상화·재점화   | 하락 원인과 물량 소화, 기존 경쟁력 유지, 다음 발표의 기대 차이          | 보호예수 해제 가능일과 실제 매도 혼동, 고객 이탈, 같은 뉴스 반복     |
| 신시장·미래 기술     | 대중화 장벽 변화, 접근 가능한 시장 확대, 모방하기 어려운 자산           | 시장 전체 성장과 해당 기업 몫의 혼동, 긴 상용화 시차, 단일 임상 의존 |

추가 데이터 계약은 아래 정도로 제한한다. 실제 구현은 기존 Zod 형식에 맞추며 기존 `change, chain, remaining, next, invalid, rotation, growth, fragility`를 재사용한다.

```ts
type Comparison = {
  eventKey: string;
  pathVersions: string[][];
  demandKey: string;
  candidate: string;
  alternative: string | null;
  mechanism: "spillover" | "adoption" | "turnaround" | "supplyRelief" | "other";
  edge: string;
  pricedIn: string;
  blocker: string;
  decisiveQuestion: string;
  horizon: "rotation" | "growth";
  preference: "candidate" | "alternative" | "unresolved";
  refs: string[];
};
```

- `refs`에는 실제 입력의 원문·공시·발표 식별자만 참조한다. 증거가 없는 우위는 검증할 질문으로 바꾼다. 같은 티커라도 비교 기간·수혜 전제가 다르면 분리한다.
- 신규 `strategies/compare.mjs`의 `compareEvent(cases, comparisons, horizon)`는 해당 사건과 기업에 연결된 근거가 있는 우선 판단만 사용한다. 비교가 모순되거나 순환하면 동률로 두고 반론을 남긴다. 타 사건의 기업을 직접 비교한 것처럼 꾸미지 않는다.
- 신규 `strategies/swing-next.mjs`의 `swingNext()`는 같은 구매 결정과 지출 항목의 대표와 대안을 먼저 고른다. 서로 다른 수혜 경로 간에는 새 정보가 바꾼 기대와 남아 있는 전파 경로, 확인 시점과 반증, 기업 비교 근거, 독립 출처 순으로 본다. 출처 수·문장 길이·시가총액을 합산하지 않는다. 고객 중복과 최초 관측·고정 ID는 동점일 때 쓴다.
- `priceState()`의 5·21일 판정은 선반영 단서로 재사용한다. 최근 급등만으로 선두를 복제하지 않고, 이미 강한 주식도 새로운 주문·고객·시장 변화가 기존 기대를 다시 바꿨다면 조건부 검토한다. 증거가 약하면 보류한다. 63일 추세는 재점화와 지속 약세를 구분할 보조 자료다.
- 1~3개월 순환 후보를 먼저 보여주고 3~12개월 성장 관점을 별도로 기록한다. 장기만 유효한 회사는 성장 관찰에 남긴다. 단기 순위와 섞지 않는다. 3위와 첫 탈락 기업 사이의 결정적 차이도 저장한다.

**상단 중복 처리**　`demandKey`는 구매자·조달 프로젝트·지출 항목·대체 가능한 제품 역할을 정규화한 키다. 모델의 임시 키를 검증 없이 쓰지 않는다. 연결이 서로 다른 사건에서 왔어도 같은 구매를 놓고 경쟁하면 한 자리다. 하나의 사건에서 생긴 냉각과 변압기처럼 독립적인 지출이면 각각 한 자리를 받을 수 있다. 구매자가 불명확하면 같은 근원과 동일 병목·제품 역할로 잠정 묶고 근거 부족을 표시한다. 서로 다른 키라도 동일 지출에 의존하면 공통 노출을 표시한다. 같은 회사의 복수 경로는 한 카드에 합치고 각 경로의 반증과 장기 가설을 보존한다.

### 4.2 기존 순위 코드에 연결하는 방식

신규 전략은 기존 `{ top, ranked, alerts, compare }`에 `fieldCalls, followups, trace`를 더한다. 아래는 실험용 호출 순서다. 보존·재개용 함수는 제안이며 실제 모델 호출은 기존 실행기만 맡는다.

```js
const input = snapshot(inputCut);
const extra = await prepareScan(db, input, inputCut, strategy.plan);
const past = graphAt(db, scope, inputCut);
const questions = planExpansion(past, input, plan);
const hints = selectHints(collectLeads(input, past, plan), plan);
await recordHints(db, runId, { questions, hints, input });
const raw = await resumeScan(runId, () =>
  scan(db, inputCut, priorView, invoke, { ...extra, questions, hints }),
);
await recordProposals(db, runId, raw.answer);
const body = await collect(raw, priorView, online);
const view = { ...body, id: hash(body) };
saveViewAndActions(db, view);
const changed = storeSignals(db, fromDaily(view), view.recorded);
const packet = await enrich(view, raw.answer, input, io);
const sealed = sealEvidence(packet, input, scope, mode);
const graph = normalizeRelations(past, raw.answer, sealed, changed);
const panel = loadPanel(sealed.cut, sealed.version);
const observations = unionFields(panel, graph).map((field) =>
  transition(past, observeField(field, panel, past)),
);
const propagation = tracePropagation(graph.paths, [...past.history, ...observations], sealed.cut);
const assessed = assessEvidence(packet, raw.answer.comparisons, graph, sealed);
const result = commit(
  db,
  view,
  {
    ...assessed,
    graph,
    observations,
    propagation,
    fieldIdeas: raw.answer.fieldIdeas,
    cut: sealed.cut,
  },
  strategy,
  decisionAt,
);
```

- `market.mjs`에서 기존 `market_views / market_actions` 저장과 `routeReviews()` 호출을 유지한다. 요약 코드에서 생략한 철회 포함 변경분은 해당 회차 전체의 근거 판본과 대조한다. 신호 저장 직후 중단되어 재처리 시 `changed`가 비어도 직전 확정 판단 이후의 변경을 다시 읽는다. `latest_signals`의 현재 상태를 과거 판단에 쓰지 않는다.
- `sealEvidence()`는 온라인에서 최종 확보 시각까지 확인한 자료를 봉인한다. 재생에서는 입력 마감을 연장하지 않는다. 조사 중 찾은 근거는 관계 평가에만 추가한다. 관측 모집단은 사전에 정한 수집 범위를 유지한다. 새 분야는 별도 표본을 만들 수 없으면 결측 관측을 남긴다.
- `memory/delivery.mjs`의 `commit()`은 기존 `registerCase()`를 유지하고 신전략에만 `{ cases, cut, previous, graph, observations, propagation, fieldIdeas, comparisons }`를 전달한다. `swingNext()` 안에서 `rankFields()` → `compareEvent()` → 상단 결정을 순수 계산한다. 모델·저장소 호출은 없다.
- 같은 트랜잭션에서 관계 판본, 관측, 기업 연결, 판단, 발행과 추가 조사 예약을 확정한다. 중첩 트랜잭션은 열지 않는다. 회사 연결과 무관하게 `decisions.body`에 당시 관측과 시차 참조를 함께 저장한다. 회사가 0개여도 `decisions.body.fieldCalls`와 로컬 발행 요약은 남긴다. 화면 전달 성공을 확인해야 실제 노출로 센다. 추가 조사는 발행 뒤에 한다.

### 4.3 사용자가 받아볼 글의 기준

가상 사례에서 에이전트 사용량이 급증했다면, 선두의 주가 상승 외에 어느 작업에서 CPU·전력 사용이 늘고 어느 구매자가 얼마나 빨리 조달할 수 있는지 확인한다. A는 신규 고객 인증이 끝나 다음 분기 발주 가능성이 있고 B는 2년 후에야 증설된다면 단기는 A, 장기는 B의 조건을 따로 본다. A가 적자여도 조사한다. 실사용 비용 절감이 추가 수요를 상쇄하거나 인증이 취소되면 판단을 바꾼다.

[dashboard/opportunities.mjs](../../discovery/hybrid/dashboard/opportunities.mjs)는 먼저 현재 주도·다음 분야와 아직 확인되지 않은 연결을 보여 준다. 기업 상단 최대 3곳에 **무슨 변화가 있었나 → 왜 이 회사인가 → 왜 아직 기회가 남았나 → 다음에 무엇을 확인하나 → 무엇이 틀리면 접나**를 보여준다. 원문·대안·재무·세부 가격은 펼침 영역에 둔다. 상단이 비어 있으면 조사 중인 가장 중요한 질문과 진행 상태를 한 줄로 알린다. 보류를 추천으로 집계하지 않는다.

## 5. 발굴과 검증 분리

### 5.1 초기 가설을 잃지 않기

현재 `selectCompanies()`는 원천 기사와 연결되지 않는 회사를 제외한다. `memory/delivery.mjs`는 순위를 받은 기업만 내부 평가를 예약한다. `case_links`는 제품을 식별자의 일부로 사용한다. 제품 미확인 후보를 그 테이블에 억지로 넣으면 보완 후 별개 기업 가설로 중복될 수 있다.

신규 `memory/006.sql`에 아래 표를 추가한다. `memory/ecosystem.mjs`가 분야와 관계를, `memory/leads.mjs`가 회사 단서를 기록한다. 아래는 제안 스키마다. 기존 가설·판단·발행·평가 예약 테이블은 유지한다.

```sql
CREATE TABLE ecosystem_nodes (
  id TEXT PRIMARY KEY, scope TEXT NOT NULL, kind TEXT NOT NULL,
  subject TEXT NOT NULL, first_seen TEXT NOT NULL, body TEXT NOT NULL,
  UNIQUE(scope, kind, subject)
);
CREATE TABLE relation_versions (
  seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, scope TEXT NOT NULL,
  root TEXT NOT NULL REFERENCES ecosystem_nodes(id), edge_key TEXT NOT NULL,
  src TEXT NOT NULL REFERENCES ecosystem_nodes(id),
  dst TEXT NOT NULL REFERENCES ecosystem_nodes(id),
  horizon TEXT NOT NULL, prior TEXT REFERENCES relation_versions(id),
  observed TEXT NOT NULL, state TEXT NOT NULL, digest TEXT NOT NULL,
  run TEXT NOT NULL, body TEXT NOT NULL, CHECK(src <> dst),
  UNIQUE(scope, root, edge_key, horizon, run)
);
CREATE INDEX relation_asof ON relation_versions(scope,root,edge_key,horizon,observed,seq);
CREATE TABLE field_observations (
  id TEXT PRIMARY KEY, scope TEXT NOT NULL, field TEXT NOT NULL REFERENCES ecosystem_nodes(id),
  session TEXT NOT NULL, observed TEXT NOT NULL, basket TEXT NOT NULL,
  method TEXT NOT NULL, panel TEXT NOT NULL, body TEXT NOT NULL,
  UNIQUE(scope,field,session,basket,method,panel)
);
CREATE INDEX field_asof ON field_observations(scope,field,observed);
CREATE TABLE leads (
  id TEXT PRIMARY KEY, scope TEXT NOT NULL, origin TEXT NOT NULL,
  subject TEXT NOT NULL, premise TEXT NOT NULL, first_seen TEXT NOT NULL,
  UNIQUE(scope, origin, subject, premise)
);
CREATE TABLE lead_events (
  seq INTEGER PRIMARY KEY, lead TEXT NOT NULL REFERENCES leads(id),
  run TEXT NOT NULL, stage TEXT NOT NULL, observed TEXT NOT NULL,
  link TEXT REFERENCES case_links(id), digest TEXT NOT NULL, body TEXT NOT NULL,
  UNIQUE(lead, run, stage, digest)
);
CREATE INDEX lead_asof ON lead_events(lead, observed, seq);
```

- 노드 ID는 영역과 정규화한 주체에 귀속된다. 과거 이름을 덮어쓰지 않는다. 관계 키는 출발·도착·관계 종류와 구매 맥락을 포함한다. 각 실행에서 상충 근거를 모아 관계·기간당 한 번만 개정한다. 직전과 같은 의미면 생략하고 A→B→A는 세 판본이다. `body`에 원천 신호·사실의 판본과 확인 질문·반증을 넣는다.
- `graphAt()`은 동일 영역이고 `observed <= cut`인 행을 먼저 고른 뒤 `(root,edge_key,horizon)`별 최신 `observed,seq`를 뽑고 그때 철회를 적용한다. 철회를 먼저 걸러 과거 관계가 살아나는 오류를 막는다. 노드·출처도 같은 시각 경계를 적용한다. 모든 연결에 대해 양끝과 근원, 이전 판본의 영역 일치를 확인한다.
- `field_observations`에 당시 명부와 방법, 자료 지문, 원시 통계와 이전 상태를 남긴다. 표본 없음은 명시적인 결측 판본으로 둔다. `lead_events.body`의 확정 연결과 `FieldCall.pathVersions`는 경로별 순서가 있는 관계 판본 ID 배열이다. `cycles.parent`는 이전 주기만 가리키며 경제적 의존 관계는 여기에 넣지 않는다. 확정 전에 임시 참조를 해소하고 미해결 건은 원제안에 남긴다. 회사 개정은 기존 `case_links`와 연결한다.
- `subject`에는 발행사 ID를 우선하고 불명확하면 사건별 임시 식별자를 쓴다. `premise`는 제품명 문구 대신 수요 경로와 수혜 전제의 고정 키다. 같은 사건의 재인용과 정정은 기존 기원으로 연결한다. 나중에 신원이 확인되면 연결 이력을 추가한다. 최초 관측 시각과 당시 미확인 상태를 고쳐 쓰지 않는다.
- `market.mjs`에서 조사 전 후보 집합과 모델에 실제로 보낸 단서를 저장한다. `scan()`이 반환되면 기업 제안을 즉시 남긴다. `collect()`·`enrich()` 실패 후에도 이력은 살아 있다. `discoverySchema`의 상세 회사 항목을 다 채울 수 없는 경우를 위해 실험 스키마에 `leads[]`를 별도로 둔다. 각 항목은 `eventKey, subject, premise, symbol, reason, question, refs`로 제한한다. 미확정 티커는 비워 둔다. 산업만 포착한 경우 기업 적중으로 세지 않는다.
- `journal.mjs`에 v5→v6 이관을 추가한다. 과거에 없던 최초 발굴 시점은 생성하지 않는다. `lead_events`에서 관측, 모델 제안, 검증 대기, 증거 보강, 반박·철회를 읽고 기존 `registerCase()`와 연결한다. 내부 선정과 실제 상단 시각은 기존 `decisions / deliveries`를 참조한다.
- 미확인 사실과 사업 반박을 구분한다. 근거는 있지만 발주가 확정되지 않았으면 가설과 확인 조건을 명시한 조건부 기회가 가능하다. 제품·고객 연결 자체가 불명확하면 조사 대기다. 실제 전제가 부정되면 해당 기간만 약화·철회한다. 비공개 자료 혼입, 허용되지 않은 URL 등은 기존 안전 검사를 유지하고 공개 단서 저장 전에 차단한다.

### 5.2 가장 중요한 질문만 추가 조사

| 단계      | 구현 위치                                                                    | 동작                                                                                                                                                                             |
| --------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1차 판정  | `market/discovery.mjs` → 신규 `market/verification.mjs`의 `assessEvidence()` | 사건 발생과 개별 수혜를 분리한다. 문구 일치, 의미상 지지, 반증, 미확인을 따로 기록한다.                                                                                          |
| 우선순위  | `verification.mjs`의 `chooseFollowup()`                                      | 직전 상단의 철회·정정, 답에 따라 상단 진입 또는 탈락이 뒤집히는 질문, 기한 임박 순으로 고른다. 단순히 빈 필드가 많다는 이유로 조사하지 않는다.                                   |
| 원문 보완 | `documents.mjs`, `finance.mjs`, `review.mjs`                                 | 제목과 일치해도 결정적 주장에 한해서 본문을 확인한다. SEC 문서면 기존 `checkSection()`을 활용한다. 개별 인용에 검증 결과를 붙인 뒤 `companyReview()`를 계산하는 순서를 유지한다. |
| 후속 처리 | `research.mjs`의 신규 `researchGap()`, `memory/journal.mjs`                  | 기존 `jobs`의 `queue / claim / finish`로 재사용한다. 같은 질문·같은 근거 판본은 한 번만 처리한다. 후속 결과는 다음 독립 판단의 입력으로 넘긴다.                                  |

기본은 시장 조사 한 번이다. 공개 자료만으로 충분하면 모델을 더 부르지 않는다. 외부 조사가 순위를 바꿀 때만 하루 최대 한 묶음으로 시작한다. 기존 `search` 작업과 UTC 일일 예산을 공유하며, `context.run` 안에서 `memo(["search", ...])`와 `invoke()`를 사용한다. 이미 심층 조사 슬롯이 사용됐거나 주간 비교가 예정되어 잔여량이 부족하면 보류한다. 모델 실패·요청 제한·토큰 초과·메모리 압박 시 현재 확보한 판단을 우선 발행한다. 새 프로세스 상시 실행이나 업체 자동 전환은 없다.

**시각 처리**　사건 발생, 공개 가능, 실제 확보, 판단, 화면 제공 시각을 구분한다. 기준 시각 이후에 확보한 정보는 기존 판단의 근거로 소급하지 않는다. 실제 온라인 실행에서 조사 도중 새로 확보한 내용은 최종 증거 마감 시각을 기록하고 그 이후부터 평가한다. 역사 재생은 정해진 마감 이전 자료로만 제한한다. `market_views.day`가 유일하고 `releaseFor(view)`가 기존 결과를 재사용하므로 첫 구현은 당일 판단을 덮어쓰지 않는다. 당일 위험 정정은 기존 경보 경로로 전달하고 다음 독립 발행에서 가설을 개정한다.

## 6. 독립 발굴과 전문가 활용을 함께 유지한다

- **일상 판단**　공개 자료로 만든 독립 판단 I를 먼저 확정한다. D3에서 기존 `experts/analysis.mjs`의 개인 종합 S가 독립 판단과 지정 글, 사적 기억을 함께 검토한다. 개인 화면은 S의 결론과 변경 사유를 우선 보여주고 I와의 차이를 펼친다. 글이 없거나 개인 분석이 중단돼도 I는 남는다.
- **정기 비교**　동일한 공개 입력, 마감, 모델, 질문, 도구와 출력 한도를 고정해 글 없는 B와 글을 더한 P를 서로 격리한다. I와 S의 단순 성과 차이를 전문가의 기여도로 쓰지 않는다. 동일한 티커라도 수혜 이유와 다음 촉매가 다르면 종목만 일치한 것으로 기록한다.
- **비교 단위**　같은 사건 포착 → 같은 수요 경로 → 다음 분야·방향·시점 → 기업과 선택 이유 → 실제 상단까지 어디서 차이가 생겼는지 비교한다. 전문가가 처음 찾은 병목, 독립 판단의 오류를 고친 반례, 오히려 늦어진 사례도 센다. B/P의 공개 관계와 관측은 같은 사본에서 출발한다. P/S가 추가한 노드·분야 명칭·표본까지 개인 영역으로 격리한다.
- **공정한 시점**　전문가 글보다 앞선 것은 단순 명부 편입, 회사만 언급, 수혜 원리까지 독립적으로 제안, 상단 제공을 구분한다. 독립 선행의 기준은 최소한 기업과 수혜 원리의 최초 저장이다. 전문가 게시 시각과 실제 수집 시각 양쪽에 대한 차이를 보존한다. 원문 발행 시각이 불명확하면 게시 기준 선행성은 미판정이다.
- **역류 방지**　전문가가 처음 제안한 기업·검색어·확인 질문은 개인 영역의 `private/*`에만 쓴다. 개인 브리핑을 위한 후속 확인도 개인 전용 작업과 캐시를 쓴다. 공개 후보 목록, 재조사 큐, 기억, 프롬프트, 공개 Pages에는 전달하지 않는다. 개인 사례에서 배운 일반 규칙은 다음 실험 버전에만 반영한다.
- **구현 범위**　D2 개선에서는 공개 단계 이력과 비교에 필요한 식별자만 준비한다. 개발판의 `expertReview / pairedReview` 기본 비활성 설정은 그대로 둔다. 현재 G1.3의 수집·결합·주간 비교는 별개로 유지한다. D3에서 동일 조건의 전문가 비교와 개인 종합을 연결하고, D5에서 발행 후 장기 성과를 정산한다.

## 7. 코드를 바꿀 순서

| 커밋 단위             | 구현 범위                                                                                                   | 완료를 확인할 시험                                                                                                                                    |
| --------------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01 · 최소 흐름        | `strategies/index.mjs`, `market.mjs`, `runtime/observed.mjs`, `evaluation/d2/compare/`                      | 기존 `swing` 응답 고정. 작은 저장 응답으로 사건 하나 → 분야 한 곳 → 기업 0~1곳 → 로컬 요약 → 만기 판정까지 한 번에 재생한다. 호출·예약·외부 배포 0건. |
| 02 · 경로와 최초 발견 | `memory/{006.sql,journal,ecosystem,leads}`, `market/ecosystem.mjs`, `ecosystem.test.mjs`                    | 첫 단서, 회사 미정, 합류·순환, 일부 철회, 판본 복원, 같은 회차 중단 후 재개를 시험한다.                                                               |
| 03 · 자료와 관심      | §3의 명부·시세 모듈, `market/attention.mjs`, `attention.test.mjs`                                           | 표본 이동, 장후 정정, 부정 기사, 재전송, 결측, 선두 제외, 동시·역순 전환을 시험한다. 미래 자료를 바꿔도 이전 관측이 같다.                             |
| 04 · 공개 탐색        | `scan.mjs`, `questions.mjs`, `discovery.mjs`, `market/leads.mjs`, 실험 프롬프트와 `expansion.test.mjs`      | 지정 종목 없이 낯선 산업에서 시작해 다음 회차에 병목을 확장한다. 관계 상한·반대 경로·티커 오인·새 사건 배분을 시험한다.                               |
| 05 · 분야와 기업 선정 | `strategies/{rotation,compare,swing-next}.mjs`, `memory/delivery.mjs`, `selection.test.mjs`                 | 분야만 발행, 독자적 기업 촉매, 적자 소형주, 같은 발주의 대안과 독립 병목, 입력 순서 뒤집기를 시험한다.                                                |
| 06 · 검증과 전달      | `market/verification.mjs`, `research.mjs`, `review.mjs`, `dashboard/opportunities.mjs`, `followup.test.mjs` | 제목만 일치, 본문 반박, 예산 소진·재개, 약화 알림, 화면 실패, 최초 노출·발행 뒤 검증을 시험한다.                                                      |
| 07 · 비교             | `evaluation/d2/compare/{run.mjs,score.py,report.py}`, 기존 `d2.test.mjs`                                    | §8을 시간순 재생하고 미사용 구간과 새 동시 기록을 분리한다. 요청·시간·최대 메모리도 보고한다. 개인 표식 격리를 시험하고 실제 B/P 연결은 D3로 넘긴다.  |

**중요한 연결 지점**

1. 현재 `market.mjs`는 일자별 raw 파일, `releaseFor()`는 view 단위로 재사용한다. 구판과 신판을 한 DB에서 순차 실행하면 새 전략이 이전 결과를 읽을 수 있다. `runtime/paths.mjs`와 `runtime/lab.mjs`에서 실험별 작업 폴더를 분리하고 읽기 전용 공개 입력만 공유한다. `prepareScan()`의 시세 보충 결과와 `enrich()`가 다시 읽는 스냅샷을 동일 판본으로 묶는다.
2. `memory/delivery.mjs`는 현재 `arms`를 발행 본문에서 뺀다. 비교 출력은 `decisions.body`와 실험 전용 요약에서 읽는다. 전략별 독립 실험이 필요하면 동일한 고정 입력으로 별도 DB에서 실행한다. 같은 가설이 다시 노출돼도 최초 적중 시계를 다시 시작하지 않는다.
3. 이전 시험의 고정 해시와 입력을 갱신하지 않는다. 신규 실험 스크립트는 별도 디렉터리에 두고 소스만 명시적으로 추적한다. 공개 문서에는 합계와 방법만 남긴다. 설정을 기존 `swing`과 기존 입력으로 돌리면 구판 동작을 선택할 수 있다. 구 스키마 재생은 보관된 v5 사본에서 한다.

## 8. 개선 여부를 판단할 실험

| 비교      | 고정하는 항목                                     | 바꾸는 항목과 지표                                                                                                                                 |
| --------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 탐색      | 당시 명부, 각 방식의 단서 수 최대 7개, 동일 시점  | 고정 테마, 세부 업종, 혼합 경로를 비교한다. 중복을 뺀 최초 포착과 명부·규모·경로별 미발굴을 본다.                                                  |
| 생태계    | 같은 출발 사건·단서 수·예산                       | 직접 연결만 허용한 경우와 다음 회차까지 확장한 경우의 추가 발굴·오연결·검증 지연·놓친 직접 기회를 비교한다.                                        |
| 관심 전파 | 동일 관계·명부·시점, 다음 분야 최대 두 곳         | 수요 근거만 사용, 직전 상대강도 순위, 관심까지 사용한 순위를 비교한다. 최초 예측이 반응보다 앞섰는지, 시장 전반 상승·공통 기업을 빼도 같은지 본다. |
| 선별      | 같은 후보·동일 원문과 마감, 같은 상단 수          | 기존 순서, 동일 수 무작위, 기존 `swing`, 새 비교 순위를 대조한다. 4~7번에서 올라온 정답과 그 때문에 밀려난 정답을 함께 센다.                       |
| 검증      | 최초 제안과 당시 사용 가능 자료, 동일 비용 상한   | 후속 보완 유무별 순위 변경, 잘못된 기업 연결, 근거 미확인, 최초 제안부터 상단까지 지연, 탈락 뒤 적중을 측정한다.                                   |
| 전체      | 기업·사건 미지정, 같은 모델·검색 조건·마감과 예산 | 구 D2와 새 D2를 독립 실행하고 G1.3 대표 기회도 병기한다. 첫 1곳과 실제 상단 전체를 따로 보고 노출 수·빈 화면·오류를 공개한다.                      |

**실험 순서**　기존 `swing` → 단서만 확대 → 다단계 생태계 추가 → 관심 관측 추가 → 기업 비교 교체 → 선택적 후속 검증 순으로 하나씩 켠다. 각 단계와 직전 단계, 완성본과 기존판을 모두 비교한다. 전체 비교는 단서 7곳·내부 10곳·상단 3곳 및 총 검색·토큰 예산을 맞춘다. 산업 2곳 예측이 없던 구판은 분야 실적을 0으로 두지 않는다. 분야 비교용 기준은 같은 날 아직 주도 전인 분야 중 직전 상대강도 상위 두 곳이다. 별도 고정 자료 실험에서는 단계별 입력을 동일하게 묶어 전 단계 차이를 제거한다.

**분야 지표**　[평가 규약](implementation.ko.md)의 5일 주도 성공률과 실제 조기 관심·거래 확산의 발생 여부를 따로 본다. 단기 주도와 초기 관심, 재점화는 서로 대신 적중할 수 없다. 최초 예측 후 다음 5거래일의 첫 상태 전환과 21·63일 누적 전환을 따로 기록한다. 기존 기회 재발행으로 예측일을 당기거나 기한을 연장하지 않는다. 비교군이 없는 새로운 분야는 근거 진척과 시점을 기록하고 상대 순위는 미판정이다.

**주 지표**　기존 평가 규약대로 상승·과열로 판단한 고정 주간 회차에서 상단 최대 3곳 중 한 곳 이상이 21거래일 신규 강세가 된 주의 비율이다. 직전 21거래일 상위 20% 밖이고 제공 후 첫 정규장 시가부터 21번째 확정 종가까지 수익률이 상위 20%, 양수, SPY 초과이며 거래대금 증가 배율이 전체 중앙값의 1.25배 이상이어야 한다. 정상 빈 회차도 분모에 넣고 미성숙·가격 누락·발행 장애는 구분한다.

**보조 지표**　당시 내부 10곳과 실제 상단 사이에서 놓친 비율, 최초 제안·첫 제공, 분야가 5일 안에 주도권에 진입해 다음 날 유지했는지, 기업의 5·63일 결과, 기간 중 10% 도달과 이후 반납, 중간 하락폭, 원문 오독과 오연결을 나란히 보고한다. 126·252일은 성장 가설이 성숙한 경우에만 평가한다. 같은 회사 반복 추천과 같은 고객의 중복 사건을 따로 집계한다.

**자료 사용**　이전 101회와 상승장 52회는 설계에 이미 활용한 진단 표본이다. 과거에 확보하지 못한 뉴스 원문은 지금 검색한 글로 대체하지 않는다. 시점이 검증된 원문이 없는 구간은 가격·탐색 단계까지만 채점한다. 원문이 있는 과거 표본과 앞으로의 동시 관찰에서는 기업명과 제품 관계를 살리되 기준 이후 자료 유입을 막는다. 검색이 진행되는 실시간 실험은 각자 실제 확인한 출처와 확보 시각을 남긴다. 순위 비교는 동결한 동일 자료로 다시 분리한다.

**판정**　후보에 정답이 늘어도 첫 화면 품질이 그대로면 탐색 개선으로만 기록한다. 기존판 대비 새로 맞힌 주와 잃은 주, 5주 단위 블록 재표집 범위, 비용·지연·근거 오류를 함께 본다. 앞선 5쌍처럼 표본이 작거나 미사용 구간에서 방향이 뒤집히면 우위 미확인이다. 과거 성과만으로 자동 운영 전환하거나 전문가 대체를 선언하지 않는다.
