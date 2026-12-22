# Sector Radar v2

미국 시장 탐색을 위한 로컬 실행기. 저장소 루트에서 Node 22.22 이상의 Node 22와 빌드된 TradingAgents 1.0.3을 사용한다. 새 설치에서는 먼저 `npm ci --ignore-scripts && npm run build`를 실행한다. 업스트림 코드와 사용자 에이전트 디렉터리는 그대로 유지한다.

## 실행

```sh
node radar/run.mjs update rotation
node radar/run.mjs view combined
node radar/run.mjs view manager
node radar/run.mjs ai rotation
node --test radar/test.mjs
```

- update는 Yahoo 수정 일봉을 받아 SQLite에 저장하고 당일 관측을 기록한다. 주간 기준은 뉴욕 월요일부터다. view는 저장된 시세로 화면과 도래한 평가만 갱신한다.
- ai는 저장된 최신 시세와 TradingAgents에 설정된 모델·Tauric 인증을 사용한다. 별도 세션 동기화나 장기 기억을 사용하지 않는다. 프로필별 주 1회 시도하며 실패해도 자동 재호출하지 않는다. 주중 다시 실험하려면 별도 프로필 이름으로 실행한다. 사용량이 추가로 발생할 수 있다. 20만 토큰과 10분은 엔진의 중단 기준이며 동시 요청과 마무리 답변으로 초과할 수 있다.
- state/프로필명.html을 브라우저로 연다. 새 결과는 새로고침으로 확인한다. state/radar.db와 보고서는 로컬에 남으며 Git에서 제외한다. API 키를 프로필에 넣지 않는다.

## 기간별 전망과 비용 관리

- `node radar/run.mjs scheduled rotation`은 뉴욕 기준 매주 첫 새 시세에 rotation·trend·risk를 호출한다. 이후 금리 민감 섹터 동시 전환, 공급망 테마 동시 전환, 섹터 전환 순으로 2개 역할을 선택한다. 그 외 새 테마는 요약만, 변화가 없으면 정량 계산만 실행한다. 판단 규칙은 control.mjs에서 변경한다.
- `node radar/run.mjs forecast rotation`은 저장된 시세로 주간 전망을 요청한다. 같은 프로필·시세 날짜에 전망 기록이 있으면 재사용한다. 수동 요청은 다른 시세 날짜에 주간 횟수를 초과할 수 있다. 엔진 실패, 잘못된 응답, 예산 부족 시 정량 전망을 유지한다.
- profiles/rotation.json의 v2.routes에서 역할과 질문별 예산을, v2.skills에서 분석 지침을 바꾼다. 자동 모델 호출을 모두 끄려면 v2.routes를 빈 객체로 설정하고 brief.enabled도 끈다. 누적 한도는 일 26만, 주 55만, 월 180만 토큰이다. 프로필 공통으로 실행 전 예약하고 보고된 사용량으로 정산한다. 미보고 시 예약량을 유지한다. 단일 질문이 한도를 초과할 수 있다. 구독 한도나 외부 데이터 비용은 추적하지 않는다.
- 5·20·60거래일별로 주도력·부상·가격 매력도의 상대순위 가중치를 달리한다. 가격 매력도는 가격 이격과 추세, 상승 확산에 기반한 실험 지표다. AI는 상위 섹터 세 개와 테마·종목 각 하나를 선택한다. 촉매와 무효화 조건은 검토용이다. 강화와 약화는 예상 순위 변화로 기록한다.
- v2-input에 지표·대상 목록·설정과 해시를, v2-response에 질문과 원문을 보관한다. 모델이 직접 쓴 날짜와 관계없이 뉴욕 발행일 다음 SPY 거래일 종가로 모든 전략의 평가를 시작한다. 마지막 일봉은 다음 거래일 시세가 들어올 때까지 잠정 처리한다. 누락된 평가는 시세가 채워지면 다시 계산하고 기존 기록은 남긴다.
- `node radar/run.mjs view rotation --public`은 v2 사용량 장부를 제외한 state/rotation-public.html을 생성한다. 게시 전 민감 정보 포함 여부를 확인한다.

## 프로필과 모듈

profiles 폴더의 JSON 파일명이 실행 이름이다. rotation은 시장 순위와 기업 선별을 연결한다. manager는 고정 자산을 이용한 모의 목표 비중 예제다. combined는 rotation을 상속하고 후보 상위 5개에 최대 15%씩 배정한다. 이 세 프로필은 가격 저장소를 공유하고 예측 이력은 분리한다. 주문·잔고·매매 체결은 처리하지 않는다.

설정의 extends는 부모를 읽는다. layers를 지정하면 순서를 통째로 교체하고 append는 뒤에 추가한다. research와 calendar 같은 상위 키는 통째로 덮어쓴다. 새 모듈은 layers 안에 .mjs로 넣으면 별도 등록 없이 로드한다. 예를 들어 layers/watch.mjs를 다음과 같이 작성한다.

```js
export default {
  provides: "watch",
  requires: ["ideas"],
  async run({ inputs, options }) {
    return inputs.ideas.stocks.filter((x) => x.rs > options.min).map((x) => x.id);
  },
};
```

profiles/focus.json을 다음처럼 만들고 `node radar/run.mjs view focus`를 실행하면 watch 탭에 결과가 나타난다.

```json
{ "extends": "rotation", "append": [{ "plugin": "watch", "options": { "min": 3 } }] }
```

각 단계는 market의 날짜 목록 dates와 prices[티커][날짜], universe의 ETF와 기업 표본, 이전 단계의 inputs, 자체 options를 받는다. 입력은 읽기 전용으로 취급한다. 결과는 JSON으로 저장 가능한 값으로 반환한다. provides 또는 프로필의 as가 출력 이름이다. requires가 앞에 없거나 출력 이름이 중복되면 중단한다. 전략 이름과 출력 이름을 분리해 기존 출력 계약을 충족하는 다른 구현으로 교체할 수 있다. 새 출력에는 기본 JSON 탭이 붙는다. 이력과 채점은 ideas, allocation 및 AI의 sector 형식에 맞춘다. 모듈은 Mac에서 실행되는 코드이므로 신뢰하는 파일만 추가한다.

## 에이전트 교체

agents 폴더에 trend.md 형식으로 새 역할을 만들고 research.agents에 name을 추가한다. 목록에서 빼면 그 역할은 모델에 제공되지 않는다. 내장 equity, macro, quant, risk도 이름으로 선택할 수 있다. 연구를 끄려면 update만 실행한다. 종목 수는 research.count로 조절한다. research.plugin은 주간 분석 레이어를 지정한다. outlook이 정량 신호를 압축해 질문을 만들며 ask(question)가 실제 TradingAgents 호출을 담당한다. 자체 프롬프트와 응답 검증을 쓰려면 outlook을 복사해 별도 이름으로 교체한다. 모델이 모든 역할을 호출하지 않거나 첫 줄의 종목 코드 3개가 서로 다른 유효한 섹터가 아니면 AI 예측을 채점하지 않는다.

## 평가 기준과 한계

- universe.txt는 그룹, ETF, 표시 이름, 관련 종목 표본을 담는다. 11개 섹터와 32개 테마의 표본이며 공식 편입 목록이나 전체 시장이 아니다. 뉴스에서 찾은 새 주제는 리포트에 기록하며 시세 추적 목록은 검토 후 이 파일에서 편집한다.
- SPY와 기준일을 일치시킨다. 최신 일봉은 잠정치일 수 있다. 필요한 시점이 없는 종목은 제외한다. ETF 상대강도는 같은 기간 수익률에서 SPY 수익률을 뺀 값이다. 최근 20거래일과 그 직전 20거래일의 차이가 가속이다. 시장 상회 비율은 관련 표본 중 최근 20일 SPY를 앞선 비율이며 표본이 비면 중립 50으로 계산한다.
- 섹터와 테마는 그룹별 백분위에 5·20·63일 상대강도, 가속, 시장 상회 비율의 설정 가중치를 적용한다. 기업은 최고 연관 ETF 점수와 기업 자체의 상대강도·가속을 조합한다. 신규 후보의 재무·뉴스·공급망 평가는 주간 AI 리포트에서 별도로 수행한다. 점수는 검증된 수익 확률이 아니다.
- 뉴욕 발행일 다음 SPY 거래일 종가를 시작점으로 5·20·60거래일 뒤 누적 수익률에서 SPY 성과를 뺀다. 기준 전략은 단순 20일 상위 3개다. 섹터 적중 수는 실제 상위 3개와 교집합의 크기다. 표본 누락 시 해당 성과는 미확인으로 둔다. 거래비용, 세금, 슬리피지는 제외한다. 최초 기록과 도래한 평가를 덮어쓰지 않는다. 주가 수정과 기업행동에 따라 재계산값은 달라질 수 있다.
- 일정은 Mac 현지 시각 화~토 08시 15분이다. 미국 휴장 시 같은 시세 날짜로 일별 기록을 중복 생성하지 않는다. 로그인 상태와 인터넷 연결이 필요하다. 잠자기 후 지연 실행될 수 있다. v2는 두 예약 모드 모두 주간 전망을 사용한다. 상태는 state/schedule.log와 state/schedule-error.log에서 확인한다.

```sh
python3 radar/schedule.py daily
python3 radar/schedule.py weekly-ai
python3 radar/schedule.py off
```

위 명령은 각각 일일 감지 등록, 이전 버전용 주간 심층 AI 포함 등록, 등록 해제다. v2에서는 심층 리서치를 수동으로만 실행한다. 같은 LaunchAgent를 교체하므로 한 가지 모드만 적용된다.

## 시장 변화 브리핑

기본 rotation 프로필의 changes 레이어가 5거래일 전과 현재의 20거래일 SPY 대비 초과수익률을 비교한다. 두 시점 모두 계산 가능한 분야만 집계한다. 시장 상회 여부가 바뀌거나 주도 상태에 들어가거나 이탈하면서 변화 폭이 섹터 4%p, 테마 8%p 이상일 때 신호로 기록한다. 임계값은 profiles/rotation.json의 changes.options에 있다. 이 값은 초기 설정이며 수익률을 예측하는 검증된 기준이 아니다.

- scheduled는 기존 Mac 시간표에 따라 시세를 갱신하고 다른 전망 경로가 선택되지 않은 새 테마 신호에 AI 브리핑을 호출한다. daily 모드에도 적용된다. 최근 5거래일 내 직전 성공 브리핑과 같은 신호뿐이면 생략한다. 별도 주간 심층 분석과 독립적이다.
- brief.enabled를 false로 설정하면 새 요약 호출이 중단된다. brief.minutes와 brief.tokens는 엔진 중단 기준이다. 프로필과 시세 날짜별로 최대 한 번 시도한다. 실패하거나 당일 근거가 바뀌면 정량 정보만 표시한다.
- 수동 실행은 `node radar/run.mjs update rotation` 다음에 `node radar/run.mjs brief rotation`을 사용한다. view와 update 자체에서는 모델을 호출하지 않는다.
- 브리핑 AI에는 시장 상회 섹터 수와 대표 분야의 변화만 전달한다. 원인이나 실제 자금 흐름을 확인하는 기능은 없다. 펼침 메뉴에서는 감지 기준과 전체 신호를 확인할 수 있다.
- 예약 실행은 로컬 state/rotation.html을 갱신한다. 공개 배포는 별도 모드로 설정한다.

## GitHub Pages 자동 배포

`python3 radar/schedule.py daily-pages`는 화~토 08시 15분 기존 작업에 `--pages`를 추가한다. Mac에서 로그인과 네트워크, GitHub 쓰기 인증이 필요하다. `python3 radar/schedule.py daily`로 바꾸면 로컬 운영만 유지한다.

분석 후 운영 장부와 로컬 설정을 제외한 시장 분석 및 완료된 리서치를 공개한다. 시세 수집 실패로 작업이 중단되거나 비밀정보 의심 문자열을 발견하면 게시하지 않는다. 생성 시각만 다르면 건너뛴다. 원격 main에서 임시 인덱스를 만들고 sector-radar.html 한 파일만 커밋한다. 강제 푸시는 하지 않는다. 로컬 main이 원격과 같고 작업 폴더가 깨끗할 때만 자동으로 동기화한다. 배포 결과는 state/schedule.log와 schedule-error.log에서 확인한다.

[공개 시장 대시보드](https://cloud9091.github.io/trading-agent-system/sector-radar.html)

## 로컬 시스템 운영 모니터링

rotation 대시보드의 시스템 운영 링크 또는 `radar/state/operations.html`을 연다. 화~토 08시 15분 Mac 현지 시간에 실행되는 기존 launchd 작업을 공유한다. 설치된 작업은 다시 등록할 필요가 없다. 새 Mac에서는 인증과 초기 설정 후 `python3 radar/schedule.py daily`로 등록한다. `python3 radar/schedule.py off`로 해제한다. 로그인 상태와 네트워크가 필요하며 수면 시 지연될 수 있다. 예약 상태는 파일 생성 시 확인하며 다음 날짜는 기본 일정에 따른 예상이다.

- 실행 완료 후 새로고침한다. `node radar/run.mjs view rotation`은 모델 호출과 운영 표본 추가 없이 로컬 화면을 다시 만든다. 공개용 HTML에는 운영 기록을 넣지 않는다.
- 최근 90회 중 예약 작업 또는 전체 작업을 선택한다. 시간과 최대 상주 메모리는 Node 프로세스 시작부터 운영 화면 작성 직전까지 측정한다. CPU는 누적 사용자·시스템 시간이다. 디스크는 작업 볼륨의 가용량, 운영 파일은 state의 일반 파일 크기 합계다.
- 시세 조회에 실패한 종목과 분석 실패 단계를 확인할 수 있다. 강제 종료로 종료 기록이 없는 실행은 다음 화면 생성 시 종료 미확인으로 나온다. 자세한 오류는 state/schedule-error.log에서 확인한다. 디스크 여유 10 GiB 미만이나 마지막 예약 작업 이후 96시간 경과 시 화면에 경고한다.
- 역할별 토큰 집계는 계측 도입 후 모델 단계 사용량이 보고된 작업부터 표시한다. 기존 작업은 총량만 유지한다. 예산은 프로필 공통이며 실행 이력은 rotation만 수집한다.

## v3 병렬 검증

기본 모델과 AI 질문은 v2로 유지한다. rotation 예약 실행은 현재 날짜의 비교 전략을 한 번 더 계산하고 별도로 기록한다. 분석기가 독립적으로 실패해도 기존 전망은 유지한다. `--no-shadow`로 병렬 관측을 끌 수 있다. 승격은 자동으로 처리하지 않는다.

- [검증 규칙](shadow/protocol.md)과 [고정 v2 설정](shadow/baseline.json)을 참고한다. 평가 화면은 [모델 검증](https://cloud9091.github.io/trading-agent-system/sector-radar.html#validation)에 있다.
- A는 20일 모멘텀, B는 기존 모델이다. C·D·E는 B에 거시·심리·두 신호를 각각 추가한다. P는 단기 반전, 중기 추세, 장기 추세를 분리한 가격 모델이다. F는 P와 두 신호를 결합한다. 거시와 심리의 순위 점수 가중치는 각각 0.25, 기본 가격 점수는 1이다. 위험 국면 분류는 분석용이다. 공통 점수를 모든 섹터에 똑같이 더하지 않는다.
- 미국 [재무부](https://home.treasury.gov/treasury-daily-interest-rate-xml-feed)의 2년물, 10년물과의 차이, 실질 10년물, UUP·USO·CPER·HYG/IEF를 거시 변수로 사용한다. [VIX](https://www.cboe.com/tradable_products/vix/faqs)와 RSP/SPY는 예상 변동성과 시장 참여의 대용치다. 실제 신용 스프레드나 투자자 설문을 뜻하지 않는다. 각 요인의 20일 표준화 변화와 126일 섹터 초과수익 상관을 결합한다. 재무부·VIX는 1세션을 지연하며 최대 3세션 전 관측까지 허용한다. 필수 입력이 부족하면 전망을 생략한다.
- FRED의 CPIAUCSL, PCEPI, UNRATE, IPMAN은 수집 시점부터 로컬에만 보관한다. 과거 발표 시점은 알 수 없으므로 점수에서 제외한다. 시세 수정 전 최근 132거래일과 새 입력을 압축 보관한다. 원천별 수집 시각과 해시를 기록한다. 별도 가설은 모멘텀 상위 3개 밖의 후보가 해당 기간에 실제 상위 3개에 진입하는지 확인한다. 문장형 AI 촉매를 자동 검증하지 않는다.
- 정밀도는 신규 선정 중 실제 신규 진입 비율이고 포착률은 실제 신규 진입 중 사전 포착 비율이다. 보유 기간 길이의 이동 블록을 1,500회 재표집한다. 겹친 평가, 현재 표본 고정, 수정 가격, 시장별 휴장 차이와 짧은 표본의 한계가 있다. 평균은 독립 투자 사례의 누적 수익률이 아니다. 스냅샷 자료는 state/research-v3에만 있다. 신규 설치에서 다시 수집하면 값이 달라질 수 있다.
- 재현 명령은 아래 순서로 실행한다. 검증 스크립트는 기존 164일 진단의 적중 건수까지 대조한다. 마지막 명령은 성과 요건 미달 시 종료 코드 2를 반환한다.

```sh
node radar/shadow/collect.mjs
node radar/shadow/sources.mjs
node radar/shadow/replay.mjs
node radar/shadow/verify.mjs
node --test radar/test.mjs radar/shadow/test.mjs
node radar/shadow/replay.mjs --gate
```
