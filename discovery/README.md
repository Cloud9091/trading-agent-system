# G1 사건 발굴 연구

[상세설계](../docs/event-investing-detailed-design.ko.md) · [자료 접근과 검증 범위](../docs/event-investing-g1.ko.md)

공식 발표에서 경로와 상장사 조사 목록을 생성하고, 다음 거래일부터 주도 분야로 바뀌었는지 재생한다. 모든 가설은 비공개 관찰 단계다. 거래와 알림, Pages, 기존 스케줄러에 등록하는 기능은 없다.

## 결과 확인

저장소 루트에서 Node 22.22.2, 기존 npm 의존성과 Python 3.11 이상을 사용한다. 모델을 사용하려면 기존 dist 빌드가 필요하다. 현재 PC에 입력과 결과가 있을 때 재생에는 네트워크나 키가 필요 없다.

```sh
node --experimental-strip-types discovery/report.ts
node --experimental-strip-types discovery/replay-check.ts
node --experimental-strip-types --test discovery/*.test.ts
node_modules/.bin/tsc -p discovery
node_modules/.bin/biome check discovery
```

- [개인 보고서](../evaluation/g1/report.md)는 로컬에 있다. evaluation 전체는 Git에서 제외된다. CURRENT의 값은 해당 실험 디렉터리 이름이다. 결과를 비교할 때 같은 디렉터리의 watch.json, tape.json, score.json과 research.sqlite를 함께 사용한다.
- watch.json은 판정 전 봉인한 관찰 목록·보류·출처·모집단·규칙 식별값을 담는다. tape.json은 읽기 전용으로 복사한 시세다. 독립 재생은 원본 입력을 당일까지만 잘라 처음부터 다시 선발한다. 이후 규칙을 바꿨을 때 처음 선발과 달라지면 검사가 실패한다.
- report.ts는 봉인 자료에서 파생된 조회용 DB와 보고서를 다시 만든다. 날짜별 가설·근거·조건과 모델 사후 검토는 분리한다. 공시 조회 결과와 정성 검토는 관찰 시점의 자료에 넣지 않는다.

## 새 실험

기존 레이더의 개인 시세 DB가 필요하다. 시세를 준비할 때 기존 운영 계좌를 변경하지 않는다. 수집하면 공개 웹사이트에 요청을 보낸다. 다음 순서대로 실행하면 새로 수집한 자료로 별도 실험이 만들어진다.

```sh
python3 discovery/collect.py
node --experimental-strip-types discovery/freeze.ts
python3 discovery/audit.py
```

선택 사항인 다음 네 명령은 기존 ChatGPT 구독과 Tauric API의 사용량이 발생할 수 있다. analyst는 시세·원문·실명 대신 허용된 범주만 사용한다. 모델이 제안한 문장은 사실이나 주문이 될 수 없다. --cache-only를 추가하면 새 모델 호출 없이 저장된 답변이 있는지 확인한다.

```sh
node --experimental-strip-types discovery/analyst.mjs
node --experimental-strip-types discovery/analyst.mjs --audit
node --experimental-strip-types discovery/analyst.mjs --open
node --experimental-strip-types discovery/corroborate.mjs
```

마지막에 결과 확인 명령으로 재생한다. G1의 최소한의 데이터 계약으로 입력이 봉인된 뒤 선택과 성적 계산을 분리한다. 최초 실험의 소스 해시는 당시 코드 기준이다. 형식 변경도 다음 실험의 새 해시를 만든다.

## 모듈 확장

| 범위           | 교체 위치                                                | 검증할 조건                                                                                        |
| -------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 발표 수집      | collect.py와 domain.ts의 Source                          | 공개일과 수정일·실제 수집일을 분리하고 원출처 중복을 제거한다.                                     |
| 산업 경로      | domain.ts의 Rule 목록, engine.ts의 select 인수           | 새 분야가 기존 상위 종목에 의존하지 않아야 한다. 자료가 없는 분야는 관찰만 한다.                   |
| 반론·개별 기업 | select의 reviewer, verification.ts의 adjudicate와 verify | 같은 원출처는 한 번만 세고 정정은 해당 관계에만 적용한다. 필수 검토자가 없으면 후보 선발을 막는다. |
| AI 연구        | analyst.mjs의 제안·반론과 미분류 탐색                    | 분리된 문맥에서 실행한다. 동일 근거와 모델 조합은 캐시를 사용한다.                                 |
| 시세와 평가    | market.ts, evaluate.ts                                   | 당시까지의 가격만 선택기에 전달하고 미래 자료는 별도 평가에 쓴다. 누락과 만기 전은 미판정이다.     |
| 데이터 보존    | store.ts와 기존 G0 메시지 해석기                         | SQLite 참조·시각·중단 상태를 검사한다. 추가 자료는 새 실험으로 분기한다.                           |

현재 반영도와 기업 실사의 입력은 검증된 시점별 자료가 있을 때만 사용할 수 있다. 이번 광범위 재생에서는 이를 충족하지 못해 자료를 빈 상태로 넘겼다. 실시간 자료 큐와 공시 전문 자동 추출기는 연결되지 않았다. 승인된 자료 없이 근거를 추론으로 대체하지 않는다.
