# 구현계획 · G1.5 L2에서 L4까지

[설계](design.ko.md) · [시험 근거](results.ko.md) · 2026-12-27

개발용 복제본 안에서만 진행한다. 아래 표에서 경로는 저장소 루트 기준이며 h/는 discovery/hybrid/를 뜻한다. 기존 운영판·G1.4를 복사해 덮어쓰지 않는다. 실제 구현한 것은 specs/g15-toss의 비교 시험뿐이다.

## L2-1 · 목록 조회와 누락 확인부터

| 파일 | 조치 및 연결점 | 완료 시험 |
|---|---|---|
| scripts/toss/read.mjs, scripts/toss/vault.mjs | 기존 readToss의 요청·오류 처리와 batchReader를 재사용한다. 허용 명령에 sectors, sector-stocks, rankings를 추가한다. GET 경로는 내부에서 만들고 US·분류 ID·기간·종류를 제한한다. 기존 stocks 결과 형식은 유지하고 별도 종목 메타 조회에 securityType, status, market, 종목 식별 정보를 추가한다. 개발 시험은 저장 응답을 주입한다 | 인증·계좌 헤더 누출 없음. 오입력, 결측 필드, 401·403·429, 요청 중단. 운영 키체인 참조와 자동 갱신 없이 fixture로 검증 |
| scripts/toss/read.test.mjs, 신규 scripts/toss/discovery.test.mjs | 최소 가상 응답으로 기존 명령과 새 응답의 형식을 고정한다 | STOCK과 ETF·ETN·예탁증서 구분. isCommonShare 단독 사용 금지. 거래 정지와 미확인을 구분 |
| 신규 h/market/catalog.mjs | resolveBranches(event, catalog)와 expandMembers(branch, baseline, snapshot) 구현. 입력 경로를 공급자 중립으로 정의한다. 분류표는 판본별 캐시, 구성 종목은 해당 사건에서 요청한 분야만 조회한다. 상장 식별자와 시점을 함께 보존하고 현 명부의 동일 심볼을 과거에 덮어쓰지 않는다 | 고정 137개 목록이 바뀌어도 동결 사례는 유지. 분류 누락, 상위·인접 분류, 다른 산업에 들어간 공급사, 적자·상장 초기, 예탁증서 별도 경로, 종목 변경을 재현 |
| 신규 h/market/catalog.test.mjs | 작은 가상 목록으로 직접 분야, 인접 분야, 어느 쪽에도 없는 발견을 시험한다 | 분류 미일치로 기존 후보가 사라지는 경우 0건. 조회 없이도 기존 공개 검색 유지 |
| h/runtime/execution.mjs, 신규 h/memory/008.sql, h/memory/journal.mjs | test 전용 분리 DB에서 8번 이관을 시험하고 journal의 허용 버전 목록도 갱신한다. compatible은 4 유지. 기존 v7 DB에 자동 적용하지 않는다. 모드는 off, catalog, observe, both로 분리하고 기본 off. shadow는 과거 입력만 읽는다 | v4와 v7 기존 시험 재통과. 개발 DB에서 이관과 재실행 중복 0. 비교 모드를 꺼도 직전 발표·기한 평가를 조회 가능 |

첫 단계의 산출물은 로컬 누락표다. 명부와 기존 자유 탐색의 차이, 확인할 질문, 독립적으로 회사 원문까지 도달했는지를 구분한다. 조회된 회사 수만으로 다음 기능을 활성화하지 않는다.

## L2-2 · 기업 탐색을 기존 사건 조사에 연결

| 파일 | 조치 및 연결점 | 완료 시험 |
|---|---|---|
| h/market/scan.mjs, h/prompts/market.ko.md, h/contracts.ts | 기존 scan의 독립 결과를 먼저 고정한다. 시험 모드에서만 구매자·병목·대체 경로를 선택적으로 추출한다. 기존 news와 ideas의 출처 키를 보존한다. A/B 비교는 같은 scan 응답을 사용한다 | 티커 없는 사건 및 정정, 아무 변화 없는 날, 사건과 무관한 순위 급등. 일정·위험·전문가 차단 유지 |
| h/market/view.mjs, h/market.mjs | actions의 followups.find 한 건을 사건별 질문 목록으로 확장한다. 기존 incident의 엄격한 형식은 유지한다. 확장 정보는 별도 로컬 기록으로 저장하고 외부 요청 JSON으로 복사하지 않는다 | 같은 사건에 회사 2개·제품 2개, 후보 0개인 미해결 경로도 후속 질문 보존. 기존 risk-review와 path-review 경로 동일 |
| 신규 h/market/expand.mjs, h/run.mjs | run의 requested 처리에서 사건과 마감에 맞는 질문을 불러온다. 선택한 기업의 공개 사업 설명·제품·고객 근거와 미조사 사유를 구분한다. 실행 시각을 별도로 보존하고 task, saved 판정에 분기 및 유효한 질문·공개 근거의 지문을 포함한다 | 같은 날 사건에 새 근거가 생기면 해당 질문만 재조사. 무관한 순위 갱신 또는 같은 응답은 기존 결과 재사용. 중복 결제 방지 |
| h/research.mjs, h/search.mjs | research의 기존 두 라운드와 io.search를 유지한다. 1라운드 판단을 공통 입력으로 고정한다. 2라운드의 prior.question 공백 종료 조건에 미확인 질문을 반영한다. researchRequest와 memo 키에 동일한 허용 자료와 판본을 사용한다. 모델 경로는 runtime/provider.mjs를 유지한다 | 추가 질문이 없을 때 호출 증가 0. 미허용 원본·명부·전문가 문구 전송 0. 기존 질문을 확장 질문으로 대체하지 않는다. 예산 부족은 미조사 표기 |
| h/market/ideas.mjs, h/market/verification.mjs, h/memory/ideas.mjs | 기존 fromResearch, fromScan, classifyIdeas와 assessEvidence 재사용. 기업별 원문·반증이 추가된 경우만 재판정한다. saveResearch와 saveMarket에서 입력 지문과 strategy를 구분하고 원안·확장을 함께 보존한다 | 동일 지출의 대안과 독립 수혜 구분, 단기와 장기 분리, 기업 단위 수급 해소, 근거 없는 순위 단독 승격 0 |
| h/ops/plan.mjs, h/ops/worker.mjs | 기존 prioritize는 유지한다. 후속 비교에 optionalEstimate와 optionalBudget을 사용한다. 실행 모드는 허용된 개발 설정으로만 전달한다. 기존 예약에 별도 작업을 추가하지 않는다 | 예산 미확인·시간 초과·공급자 중단 때 기본 브리핑과 위험 경보 정상. 정기 설치 및 발행 권한 변화 없음 |

**자료 전달 경계**　기본은 로컬 전용이다. 외부 모델 사용 권한이 확인되기 전에는 해당 API가 고른 기업과 그 선택에 의존한 질문을 외부로 보내지 않는다. 로컬 누락 비교와 가상 입력으로 시험한다. 공급자 전환, 신규 에이전트, 분류별 별도 반복 호출은 도입하지 않는다.

## L2-3 · 관심 관찰과 시각 검증

| 파일 | 조치 및 연결점 | 완료 시험 |
|---|---|---|
| 신규 h/market/attention.mjs, h/market/track.mjs | 기존 track의 위험 신호 처리가 끝난 뒤 독립적으로 기록한다. diffAttention(before, now)는 같은 주체·기간·표본 수·동일 거래 구간끼리 비교한다. 같은 집계 시각은 중복 제거한다. 시장 순위와 토스 순위는 분리한다 | 첫 관측, 순위권 이탈, 새 진입, 휴장, 누락 후 재개, 1일과 1주 혼용, 동일 순위 재수신. 순위가 후보 점수·수혜 증거·매수 신호가 되지 않음 |
| 신규 h/memory/discovery.mjs, h/memory/008.sql | snapshot은 provider·market·kind·기간·세션·asOf·digest로 식별한다. branch는 eventKey·revision·horizon·questionHash로, observation은 branch·listing·origin·snapshot으로 중복 제거한다. run 연결은 별도 관계로 둬 기권·미조사도 보존한다 | 재시작과 재실행 중복 없음. 당시 가용 시각 이후의 관측을 이전 run에 결합할 수 없음 |
| scripts/toss/calendar.mjs, scripts/toss/read.mjs, h/market/prices.mjs | 기존 session의 open, close, next로 prices와 move의 고정 16시 판단을 교체한다. 기존 daily 두 봉 동작을 유지하고 필요 종목에만 1분봉 조회를 추가한다. 시간 범위·지연·정규장 반환 여부를 먼저 대조한다 | 미국 13시 조기 종료 직후 공시, 휴장, 서머타임, 봉 누락, 시간대 불일치, 주식분할. 소급 진입과 가격 기준 혼용 0 |
| 신규 h/market/attention.test.mjs, h/market.test.mjs, h/g15-ideas.test.mjs | 시각·자료 유실·후보 역할 회귀와 양방향 입력 순서를 함께 시험한다 | 실제 두 시점이 없으면 ‘변화 미확인’. 가상 순위 상승만으로 미확인 공시가 채택되지 않음 |

## L3·L4 · 실제 효용을 확인할 때만

- L3는 순위 가중치 변경을 보류한다. 새 사건에서 동일한 조사 수와 같은 원문 접근 한도로 A와 B를 나란히 비교한다. 같은 날의 회사 선택 이유, 단서→원문 도달, 미검토 기업, 잘못 추가한 후보, 순서 민감도, 추가 토큰과 지연을 남긴다. C는 반복 관측이 쌓인 다음 검토 순서를 바꿔 얻은 증분만 시험한다.
- L4는 h/memory/ideas.mjs의 기존 idea_outcomes와 markDelivery를 재사용한다. 신규 h/memory/outcomes.mjs에서 내부 판단 시점과 개인 전달 시점의 5·21·63거래일을 따로 채점한다. h/experts/follow.mjs에서 단일 비교군이 없을 때 개별 성과까지 버리거나 다른 종목 결측으로 전체를 보류하는 동작을 분리한다. h/experts/analysis.mjs와 paper.mjs의 개인 경로는 독립 기록 확정 이후에만 연결한다.
- h/dashboard/view.mjs는 개인 화면에 최초 발견, 이미 움직인 폭, 아직 미확인인 근거와 전문가보다 빠른지 여부를 표시한다. h/dashboard/public.mjs와 pages.mjs에는 원본·선택 경위·개인 가설을 싣지 않는다. h/pages.test.mjs에서 비공개 필드와 비공개 경로로만 나온 기업의 공개 누출을 확인한다. 정기 실행과 외부 게시 변경은 별도 전환 결정이 있을 때만 진행한다.

## 확인과 복귀

각 묶음마다 개발본에서 npm run build, 아래 기존 회귀 및 해당 묶음의 신규 시험을 실행한다. 비교가 지연되거나 독립 가설이 덮이거나 공개 경계에 문제가 생기면 새 모드를 off로 바꾸고 기존 실행을 유지한다. 이때도 기존 기록과 만기 평가를 삭제하지 않는다.

```sh
node --experimental-strip-types --test scripts/toss/*.test.mjs discovery/hybrid/g15-*.test.mjs discovery/hybrid/market.test.mjs discovery/hybrid/pages.test.mjs
```
