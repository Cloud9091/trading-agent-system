# G1.3 구현 전수 대조표

[설계 안내](README.ko.md) · [상세 규격](design.ko.md) · [작업 순서](implementation.ko.md) · 2026-12-26

**기존 처리 흐름을 보존하고 회사별 판단과 검증을 공통으로 붙인다.** 이번 변경 범위는 시험본 철수, 기준본 확보 및 설계다. 아래 분류는 향후 개발 작업이다. 같은 파일의 유지 기능까지 삭제하라는 뜻으로 읽지 않는다.

## 실제 호출 관계

| 출발점 | 실제 경로 | 끊기는 곳과 판단 |
|---|---|---|
| [Mac 예약](../../discovery/hybrid/schedule.py) | 두 예약 → [trial](../../discovery/hybrid/trial.mjs) → [runSlot](../../discovery/hybrid/ops/worker.mjs) → 별도 Node 작업 → 운영 화면·통합 화면 → 공개용 Pages. 연구 예약은 이어서 전문가 작업 수행 | 조사와 속보의 분리는 살린다. 같은 연구 경로에서 긴 조사가 개인 수집을 늦출 수 있다. 연구 실패와 수집 공백을 따로 표시한다 |
| 장전 | [decide](../../discovery/hybrid/ops/plan.mjs) → market → scan → collect → market_views·market_actions → signals → 기존 경로 점검 | 결과 형식은 대표 opportunity 하나다. 추가 후보가 뉴스의 관련 종목이나 저녁 조사에만 남을 수 있다. 장전부터 여러 기업의 이유가 필요하다 |
| 장중 | pulse → track → headlines·equity → storeSignals → routeReviews → 일정·실적 확인 → pulses | 기사와 가격 단서는 즉시 저장된다. 원인, 사업 전제 반증, 해소는 별도 판정이 필요하다. 현재 별도 위험 상태 저장에는 전문가 테이블 존재 조건이 있다 |
| 마감 후 | decide → 신규 run 또는 watch 재검토 또는 expert deep 중 한 경로 선택 | 긴급 기존 재검토와 순번, 공시 추가 조사와 신규 사건이 한 슬롯을 놓고 경쟁한다. 대기 중인 경로와 선택 이유를 보존한다 |
| 공개 심층 | run → research → search·documents·finance → review → CURRENT·seed → paths·sources·revisions | 1차 질문 후 필요 시 추가 검색, 회사와 원문 대조, 독립 반론을 수행한다. seed는 첫 응답과 반론, 제품 검색어를 요구한다. 반론 미완료·제품 미상 후보도 조기 기록이 필요하다 |
| 개인 연구 | scheduled → collectSources·recognize → analyze → refresh·register → markPaper. 전문가에서 유래한 추가 심층 자료는 별도 회사 DB에 저장 | 일상 독립 전망은 신선한 시장 결과를 재사용한다. 별도 짝 비교에서는 blind·augmented를 먼저 얻고 combined를 만든다. 기존 설계를 그대로 살린다 |
| 기존 평가 | latestRound → expert_cases → Radar 테마 및 Yahoo 조정 일봉 → judge·outcomes. paper는 전일 목표 비중 관찰 | 지정 출처가 없거나 결합 실패 시 공개 기업 전체를 평가할 공통 진입점이 없다. 기회 적중, 사용자의 선택, 자본 수익률을 분리한다 |

## 파일별 처리

경로는 [discovery/hybrid](../../discovery/hybrid/) 기준이다. 세부 구현 단위는 [계획](implementation.ko.md)의 D0~D6와 일치한다. 유지도 회귀 시험을 한다. 확장은 기존 입출력을 읽을 수 있게 기능을 추가한다. 수정은 기존 동작 중 명시한 부분을 바꾼다.

| 파일 | 분류 | 계승하는 기능과 변경할 부분 | 작업 |
|---|---|---|---|
| `trial.mjs` | 확장 | 두 실행 경로와 배포 순서를 보존한다. 관찰·평가 종료 시점을 따로 두고 개발 환경에서는 외부 효과를 끈다 | D0·D6 |
| `schedule.py` | 수정 | 기존 예약 소유권과 중복 방지를 유지한다. 고정 시험 날짜와 평가 종료를 분리한다. 운영 전환 전까지 파일 설치 금지 | D6 |
| `ops/plan.mjs` | 수정 | claim·우선순위·하루 예산 유지. 거래 세션, 보류 근거, 공개·개인별 연구 순번, 동일 입력 재개를 추가한다 | D1·D5 |
| `ops/worker.mjs` | 확장 | 하위 프로세스 허용 환경·시간 제한을 유지한다. 작업 유형별 시작·종료·복구·신선도와 자원 관측을 남긴다 | D0·D5 |
| `ops/brief.mjs` | 확장 | 운영 이력에 자료 누락, 개인 결합 여부, 배포 지연, 만기 대기를 더한다 | D5 |
| `store.mjs` | 수정 | 원자적 파일 출력과 실험별 응답 재사용 유지. 환경별 출력 루트와 판단 시각·권한·프롬프트·스키마 지문 추가 | D0·D1 |
| `runtime/config.mjs`, `runtime/provider.mjs` | 유지 | 설정 선택, 서비스별 키 주입, 프로세스 내 고정, 동일 실험 확인, 호출 전 인증. 새 조사 전용 설정을 따로 만들지 않는다 | D0 |
| `runtime/codex.mjs`, `runtime/hosted.mjs` | 확장 | 격리 CLI와 Claude·Gemini 요청, 검색 허용 여부, 사용량 영수증을 유지한다. 실제 지원 한도와 안내성 요청을 구분해 기록한다 | D0·D5 |
| `runtime/document.py`, `runtime/pdf.swift`, `documents.mjs` | 확장 | HTML·PDF 일부 원문 대조, 허용 도메인 보존. 접근 실패·구절 불일치·주장 불일치를 구분한다 | D2 |
| `market.mjs`, `market/scan.mjs`, `prompts/market.ko.md` | 확장 | 최초 무지정 검색, 월요일 재검토, 기대와 수정 기록을 보존한다. 하위 호환 대표 한 건과 복수 후보·미해결 질문을 같은 결과에서 만든다 | D2 |
| `market/view.mjs` | 수정 | 시점·URL 필터와 기사·일정 대조를 유지한다. 뉴스 6건·기사당 티커 2개라는 표시 제한이 후보 전체를 지우지 않게 한다. 같은 URL 정정과 사건 식별을 분리한다 | D1·D2 |
| `market/calendar.mjs` | 확장 | 일정 순위, 미정·연기·취소, 사전 전망 동결, 발표 후 정정을 보존한다. 기업·기간별 확인 조건과 연결한다 | D2 |
| `market/feed.mjs`, `market/live.mjs` | 확장 | 당일 매크로·뉴스, 중요·최신 병렬, 지연 기사 복구, 먼저 전달하는 긴급 신호 보존. 당일 수정본, 커서 잔량, 실적 확인 대상 교체를 기록한다 | D2·D4 |
| `market/prices.mjs` | 확장 | 뉴욕 시각·세션·시세 신선도와 사건 반응 유지. 현행 짧은 일봉 조회와 평가용 장기 자료를 분리한다 | D3 |
| `market/signals.mjs` | 수정 | 정정·철회·이전 작업 무효화·노출 연결 유지. 같은 미분류 주제 일괄 중복과 신규 경로의 과거 단서 연결 누락을 해소한다 | D2·D4 |
| `market/track.mjs`, `pulse.mjs` | 수정 | 잠정 위험 선저장·발표 추적 유지. 개인 테이블이 없어도 공통 위험을 기록하고 개인 종목을 공개 실적 조회에 섞지 않는다 | D4 |
| `market/brief.mjs`, `market/pulse-brief.mjs` | 확장 | 개별 상세본과 재생 경로 유지. 통합 화면과 같은 개정·자료 공백을 가리킨다 | D4 |
| `contracts.ts`, `search.mjs` | 확장 | 공개 사건 입력, 1차 및 질문 한정 후속 탐색, 반증 조건 유지. 회사별 역할·경쟁 대안·전파 단계를 추가한다 | D2 |
| `run.mjs`, `research.mjs` | 확장 | 기존 결과 재생·남은 시간 관리·1차 자료 보존. 회사별 질문과 미완료 상태도 공통 후보에 연결한다 | D2 |
| `finance.mjs` | 수정 | 공시와 과거 시점 재무를 확인한다. 일자 단위의 known_at과 캐시를 실제 기준 시각으로 좁힌다. 결측은 기업 배제 사유로 쓰지 않는다 | D1·D2 |
| `review.mjs` | 확장 | 출처 확인분·기업 재무만 전달하는 독립 반론과 서비스별 경로 유지. 미확인 주장별 가장 빠른 반례와 적용 범위를 연결한다 | D2 |
| `report.mjs`, `probe.mjs` | 유지 | 조사 상세본, 공통 출력 도우미, 별도 진단 경로를 보존한다. 진단은 일상 필수 호출에서 제외한다 | D0 |
| `memory/001.sql`, `memory/002.sql`, `memory/003.sql`, `memory/004.sql` | 유지 | 설치된 이관 이력은 고치지 않는다. 추가 이관은 다음 번호부터 시작한다 | D1 |
| `memory/journal.mjs`, `memory/research.json` | 확장 | 트랜잭션·임대·호출 선기록·정산과 프로필 유지. 단계별 재개와 추가형 이관을 연결한다 | D1·D5 |
| `memory/watch.mjs`, `memory/market.mjs` | 확장 | 기존 제품 중심 경로와 기간별 지지·상충·약화·만료 유지. 별도 기업 식별, 근거 개정과 선행 후보를 연결한다 | D1·D2 |
| `memory/recheck.mjs`, `watch.mjs` | 수정 | 후속 IR 전용 탐색과 회차 순번 유지. 동일 URL 개정·늦은 반증·새 근거 없음·미응답을 구별한다 | D2 |
| `memory/brief.mjs` | 확장 | 최초 판단과 수정 경로 표시를 기업 기준으로 이어 붙인다 | D4 |
| `memory/aaoi.json`, `memory/replay.mjs` | 유지 | 저장된 공식 발표와 기존 경로 재생 사례. 참조 DB가 필요하므로 빈 시험 DB에서는 별도 검증한다 | D0 |
| `expert.mjs`, `experts/operation.mjs` | 수정 | 수집 시계, 일상 결합, 토요일 비교, 마감 검토 유지. 하루 한 번 시도 표시가 실패 후 재개를 막는 부분을 변경한다 | D3·D5 |
| `experts/db.mjs` | 확장 | 원문·개정·시각·철회·접근 설정 유지. 공개 분석에 쓰이지 않는 사적 기억과 비교 입력 참조를 추가한다 | D1·D3 |
| `experts/sources.mjs`, `experts/recognize.swift` | 유지 | 네이버·Threads·수동 입력·OCR·부분 자료 구분. 기존 수집기 하나만 운영한다 | D0 |
| `experts/x-chrome.mjs`, `experts/chrome-lifecycle.mjs`, `experts/x-profile.mjs` | 유지 | 제외 계정, 인용 한 단계, 중복 억제, 제한 이후 재개, 탭 하나, 소유한 Chrome만 종료. 로그인용 명령 분리 | D0 |
| `experts/analysis.mjs` | 확장 | publicSnapshot·select·normalize·analyze, 출처별 기회 배분, 반론·인용·이전 교훈, blind·augmented·combined 유지. 독립 글 전체와 기업별 기여를 연결한다 | D3 |
| `experts/deep.mjs` | 확장 | 공시를 바탕으로 새 질문을 만들고 개인 기업 DB를 분리한다. 마지막 조사 한 건 외에 관련 기업별 근거를 고른다 | D3 |
| `experts/follow.mjs` | 수정 | 기존 register·judge·outcomes 결과 보존. 배열 순서 식별 제거, 공개 독립 발행도 종목별 등록, 기존 종가 평가와 새 시가 평가 병기 | D3·D5 |
| `experts/paper.mjs` | 수정 | 기존 A~D 관찰 계좌와 과거 결과 유지. 공통 위험 기록을 읽는 후속 소비자로 바꾸고 원인별 해소를 구분한다 | D4·D5 |
| `experts/brief.mjs` | 확장 | 관측 상태·증분·변경 이유와 비교 가능 여부를 개인 화면에 표시한다 | D4 |
| `dashboard/view.mjs`, `dashboard/controls.js`, `dashboard/style.css` | 확장 | 통합 화면에서 기존 판단과 자료를 펼칠 수 있게 한다. 상단 기회와 변경 알림, 개인 기록을 붙인다 | D4 |
| `dashboard/public.mjs`, `dashboard/pages.mjs`, `pages.mjs` | 확장 | 허용 필드 기반 공개 작성·검사·미리보기 유지. 공개 독립 판단과 배포 성공 시각만 추가한다 | D4·D6 |
| `README.md`, `tsconfig.json` | 유지 | 현행 실행 안내와 타입 확인 범위 보존. 전환 시 문서와 실행 예시를 함께 갱신한다 | D6 |
| `hybrid.test.mjs`, `memory.test.mjs`, `market.test.mjs`, `pulse.test.mjs`, `trial.test.mjs` | 확장 | 무지정 탐색, 부분 실패, 개정·이력, 일정·정정과 예산·재개 회귀 | D0~D5 |
| `experts.test.mjs`, `x-chrome.test.mjs`, `provider.test.mjs`, `pages.test.mjs`, `dashboard.test.mjs` | 확장 | 권한·비교·모델별 분리·수집 제한·공개 출력·사용자 입력 회귀 | D0~D6 |

## 공통 자산과 실험 코드의 경계

[기준 목록](../../evaluation/g13-design-20261226/coverage.csv)은 797개 파일의 해시·위치와 정적 선언·참조 색인이다. 직접 동작을 대조한 hybrid 78개와 관련 경로, 정적 목록으로 확인한 주변 코드, 생성 파일을 구분한다. 생성 파일을 별도 기능으로 세지 않는다.

| 범위 | 현재 역할과 보존 판단 |
|---|---|
| [TradingAgents 원본](../../src/) 175개와 빌드 결과 345개 | config·models·data의 인증, 플랫폼과 가격 공급자를 유지한다. CLI·agents·tools·engine·compute·contracts·store·headless는 기존 분석/실험 진입점으로 보존한다. engine/calendar는 요일 문맥용이라 거래소 달력의 대체물이 아니다. dist를 직접 고치지 않는다 |
| [Radar](../../radar/) 55개 | pipeline·profiles·layers의 교체와 결합 방식을 참조한다. prices와 universe, 분류 이력, registry·grade, Pages와 지도·색상·원형 궤적·기존 운영 화면은 유지한다. shadow 연구는 대조군으로 둔다. 신규 전략이 두 번째 수집 예약이나 배포자를 만들지 않는다 |
| [G1](../../discovery/), [G1.1](../../discovery/v11/), [G1.2](../../discovery/v12/) 등 60개 | G1의 domain 해시, G1.1의 세 관점·조건부 가설, G1.2의 증거·재무·대안 비교와 과거 시험을 보존한다. 특히 finance의 v12/evidence 의존과 과거 표본 검증을 유지한다. 과거 선별 문턱은 현행 발굴의 필수 조건에 넣지 않는다 |
| [G0](../../specs/investing/) 10개 | contracts·policy·ledger·schema·trial의 역할과 시점·권리·모의 검증을 준거로 유지한다. modules.json은 가상 구현 목록이다. 현재 운영이 13개 역할을 모두 실행한다고 해석하지 않는다 |
| 문서 16개와 그 외 58개 | 설계 12개는 [문서 안내](README.ko.md)의 이력으로 보존한다. 기존 앱 사용 설명과 에이전트·스킬 사양, CI·패키징·테스트 도구, 라이선스·정적 자산의 기존 책임은 유지한다 |

## 새로 맡길 책임과 중단할 동작

| 새 책임 | 붙일 위치 | 대체 후 중단할 동작 |
|---|---|---|
| 기준 시각별 관측 목록, 회사·가설·발행 연결 | memory 하위 공통 기록과 추가 SQL | 대표 기회 한 건·최신 CURRENT를 후보 전체로 해석하는 동작 |
| 사건·후발·재점화 탐색 결과의 공통 계약과 스윙 정렬 | 시장 분석 결과 변환과 strategies 하위 순수 함수 | 작성 순서·글 길이·같은 기사 복제·흑자 여부를 순위 근거로 삼는 방식 |
| 독립·짝 비교·개인 결과의 관계 비교 | expert 분석의 출력 변환 | 상이한 입력을 공정한 짝으로 보거나 개인 연구 성과를 독립 실적으로 귀속하는 방식 |
| 시장 국면과 원인별 사건 기록 | 기존 pulse와 마감 검토에서 호출할 risk 하위 계산 | 단일 위험 플래그를 모든 산업에 적용하거나 전문가가 있어야 공통 감시를 기록하는 방식 |
| 화면 노출·기회·기업별 평가·오류 분류 | follow의 공용 부분과 dashboard | 종목 배열 순서를 식별자로 쓰거나 일부 시세 누락으로 모든 개별 결과를 버리는 방식 |
| 거래 세션과 단계별 재개, 개인 피드백 | ops와 개인 화면 | 고정 열 거래일만으로 장기 평가를 끝내거나 하루 단일 시도 기록으로 재개를 봉쇄하는 방식 |

**폐기 단위는 위 동작이다.** 기존 공개 경로·과거 성적·기존 DB 테이블의 일괄 삭제는 계획에 없다. 이전 시연의 별도 CLI·DB·스케줄·대시보드는 철수했다. 그 시연의 시험 아이디어와 실패 사례는 회귀 자료로만 쓴다.

