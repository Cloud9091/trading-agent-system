# G1.1 · 사건에서 다음 수요를 찾는 비공개 실험

[설계와 검증 기준](../../docs/event-investing-discovery-redesign.ko.md) · [G1 비교군](../README.md) · [로컬 결과](../../evaluation/g11/report.html)

G1.1은 한 사건에서 파생되는 세부 산업과 그 가설이 틀릴 수 있는 이유를 찾는다. 순환매는 1~3개월, 성장 가설은 3~12개월을 관찰한다. 원자료와 모델 응답, 보고서, 관찰 기록은 Git에서 제외한 `evaluation/g11/`에 보관한다. 정기 작업, 공개 Pages, 주문, 모의계좌는 변경하지 않는다.

## 첫 재생에서 확인한 것

2026년 12월 21일까지의 기존 G1 가격으로 계산했다. 원래 G1은 63건 중 5건 적중, 신규 주도 진입 167회 중 5회 포착이다. 이번 표본은 공개 자료를 나중에 모아 되돌려 본 개발용 실험이다. 취재 안내와 제품 소개를 구분하고 태그를 고치는 데 같은 표본을 썼다.

| 관찰                       | 결과                                                                                                                                                          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 자료                       | 12개 기업의 3개 시점 분기 공시 36건, 미국 산업생산 11건, 제품·채택 21건, 별도 상업 발표 2건                                                                   |
| 심사                       | 70건 중 7건 조사, 63건 보류. 분기 실적 단독 채택 0건                                                                                                          |
| 전망                       | 전체 70건 모두 무조건적 방향은 세 관점에서 미확인. 210개 조건부 가설은 독립된 가정                                                                            |
| 기업                       | 파생 분야의 수혜 기업 연결 0건. 모의 적격 0건                                                                                                                 |
| 직접 가격 검증             | 직접 대표 ETF 0건. 적중률 미판정. 동일 날짜·동일 수량 비교 0쌍                                                                                                |
| 간접 가격 참고             | 6건 중 이미 주도한 1건 제외. 5일 0/5, 21일 1/5. 21일 무작위 28%, 유사 순위 15%, 모멘텀 80%                                                                    |
| 기존 규칙을 새 표본에 적용 | 제품 표본과 확장 표본 모두 5일 1/13, 21일 4/13. 기존 규칙은 원문이 있는 제품의 제목과 요약을 읽고 추가 자료는 정규화된 분류와 태그만 읽음                     |
| 21일 포착 실패             | 같은 가격 기간 167회 중 139회는 해당 ETF로 연결된 가설이 없고, 24회는 보류, 4회는 간접 비교뿐                                                                 |
| 재현                       | 54개 판단일에 이후 자료를 제거하고 모든 카드 대조. 모델은 gpt-6.2-sol. 동일 입력을 공유해 최종 177개 응답 97,946토큰, 수정 전 실행 포함 사용 기록 113,908토큰 |

실시간 발굴 우위는 검증되지 않았다. 원문 대조를 통한 독립 심사 30건, 직접 비교 가능한 세부 분야 바스켓 확보, 장기 만기, 미사용 자료의 실제 성과 검증은 남아 있다. 데이터 수집비나 구독 잔여량은 토큰에서 추정하지 않는다.

## 로컬 재현

Node 22.22.2, 설치된 의존성, 기존 G1 봉인본과 로컬 캐시를 사용한다. 보고서만 다시 만들 때는 마지막 명령 하나로 충분하다. 자료, 정책 코드, 모델 응답, 가격의 해시가 일치해야 한다. 모델이나 분석 규칙을 수정하면 새로 봉인한다. 기존 실행별 HTML과 결과 JSON은 각 실행 폴더에 남는다.

```sh
node --experimental-strip-types discovery/v11/research.mjs
node --experimental-strip-types discovery/v11/freeze.mjs
node --experimental-strip-types discovery/v11/report.ts
```

새 환경의 수집과 모델 실행에는 프로젝트 빌드, G1과 같은 ChatGPT 연결 및 Tauric 설정이 필요하다. 다음은 네트워크와 사용량이 발생하는 선택 명령이다. 첫 두 명령은 정해진 과거 표본 수집용이다. `--online`을 생략하면 캐시만 읽는다. 최초 수집에서 기준 메타데이터가 누락된 MSFT 파일이 있는 환경에서만 `collect.mjs --verify-pilot`으로 응답을 대조한다.

```sh
node discovery/v11/collect.mjs
python3 discovery/v11/production.py
node --experimental-strip-types discovery/v11/research.mjs --online
```

- `inputs.ts`는 공시 접수일과 비교 기준 시점, 단위, 분기 길이를 확인한다. 기업 목록은 현재 지정한 12개로 생존 편향이 있다. 전분기 비교에는 계절성이 남는다. [연준 G.17](https://www.federalreserve.gov/releases/g17/)은 월별 발표본에서 생산량 변화를 읽는다. 특이한 발표 간격이나 누락된 표는 보간하지 않는다. 생산 증가는 시장 지출을 확정하지 않는다.
- `examples.ts`는 [코닝·메타 계약](https://www.corning.com/worldwide/en/about-us/news-events/news-releases/2026/01/corning-and-meta-announce-multiyear-up-to-6-billion-agreement-to-accelerate-us-data-center-buildout.html)과 [세일즈포스 실적](https://investor.salesforce.com/news/news-details/2026/Salesforce-Delivers-Record-First-Quarter-Fiscal-2027-Results/default.aspx)을 원사건으로만 사용한다. 계약 상한, 매출 실현, 고객 유지, 추가 장비 구매는 별개다.
- `research.mjs`는 제안, 별도 문맥의 반론, 조건부 방향을 저장한다. 같은 모델을 사용하므로 오류가 서로 연관될 수 있다. 날짜, 기업명, 가격, 후속 결과는 모델 입력 필드에 넣지 않는다. 모델이 본 문구는 태그와 증감·부호 중심이다. 이 방식은 기업별 변화 규모, 경쟁 관계, 시장 기대를 놓칠 수 있다. 일일 합계 12만 토큰을 기준으로 요청 전 예상량을 예약한다. 실제 비용 상한을 보증하지 않는다.
- `logic.ts`는 같은 원출처와 내용, 중복 주제를 제한하고 하루 최대 3건을 고른다. 발표 다음 첫 거래일을 기준일로 가정한다. 이전 가설과 같은 주제의 새 관찰은 연결한다. 다른 표현의 동일 주제나 같은 고객 예산까지 완벽히 식별하지 못한다. 같은 출처의 정정은 기존 ID를 참조한다.
- `measure.ts`는 당일 비주도였던 ETF가 이후 5일 또는 21일 안에 처음 주도로 진입한 뒤 다음 거래일까지 유지했는지 판정한다. 최초 일시 진입 뒤의 재진입으로 성공을 소급하지 않는다. 비교 ETF는 31개이며 SPY 초과 상승과 20거래일 상위 20%를 동시에 요구한다. 기초 가격은 G1과 동일하다. 단순 상대수익에 거래비용이나 매매 체결은 들어가지 않는다. ETF 적합성은 검토자의 분류이므로 향후 직접 매핑은 편입 종목을 추가 확인해야 한다.
- `followup.ts`는 21·42·63일 순환매와 63·126·252일 성장의 사업 근거를 따로 판정한다. 독립 출처가 없으면 미판정이다. `runs/<id>/result.json`에 비교군과 후속 결과, `research.sqlite`에 관측, 판단, 조건, 점검, 미포착, 일별 빈 기록을 둔다.

## 새 자료와 실제 관찰

`evaluation/g11/inbox/*.json`에는 [Observation](types.ts) 한 건씩 넣는다. 기계가 원문 사용권을 판단하지 않는다. `derived`의 group, tags, metric, unit에는 외부 전송이 가능한 익명 파생 정보만 허용한다. 비공개 자료는 `private`으로 표시한다. 정정은 새 id와 supersedes로 연결한다. observed는 실제 수집한 시각, day는 뉴욕 현지의 최초 이용 가능일이다.

`proofs.json`의 proof와 metrics 배열은 [기업 근거 계약](logic.ts)을 따른다. 원사건 근거는 사건 ID, 파생 가설은 result.json의 follow[].key에 연결한다. 직접 출처 하나 또는 독립 출처 둘을 연결별로 요구한다. 외부 구매, 자체 비용 절감, 가격 결정력을 구분한다. 반영도 세 값은 0~1이다. 재무, 거래, 주당 실익, 품질, 위험 필드는 true가 심사 통과를 뜻하며 runway와 catalystDays는 일수다. `findings.json`은 [후속 근거](followup.ts) 배열이다. 고객, 납품, 재무 위험과 독립 반증의 수집·검증에는 현재 별도 입력이 필요하다.

최초 등록은 `node --experimental-strip-types discovery/v11/shadow.ts --register`로 수행했다. 70개 기존 출처를 제외하고 시작 시점을 고정했다. 정기 작업은 등록하지 않았다. 이후 새 사건이 있고 당일 종가가 들어온 뉴욕 17시 이후에 아래 흐름으로 그날 기록을 추가할 수 있다. 지나간 날은 소급 등록할 수 없다. 자료가 없는 날도 빈 기록을 남길 수 있다. 모델·규칙이 달라지면 별도 실험으로 등록한다.

```sh
node --experimental-strip-types discovery/v11/research.mjs --online
node --experimental-strip-types discovery/v11/freeze.mjs --current-prices
node --experimental-strip-types discovery/v11/report.ts
node --experimental-strip-types discovery/v11/shadow.ts --record
```

과거 재생 보고서와 실제 관찰 기록은 분리된다. 실제 기록은 `shadow/<정책 해시>/`에서 확인한다. 기록을 새로 넣지 않고 확인할 때는 `--record`를 생략한다. 유효한 독립 사건 30묶음과 만기를 확보하기 전에는 승격하지 않는다. 자동 승격은 없다.

## 회귀 검사

```sh
node_modules/.bin/tsc -p discovery/v11
node_modules/.bin/biome check discovery/v11
node --experimental-strip-types --test specs/investing/*.test.ts discovery/*.test.ts discovery/v11/*.test.ts radar/test.mjs radar/shadow/test.mjs
node --experimental-strip-types discovery/replay-check.ts
```
