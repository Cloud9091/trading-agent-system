# G1.5 L2-1·L2-2 개발판

[실시장 비교 결과와 한계](results.ko.md) · [설계](../g15-toss/design.ko.md) · [파일별 계획](../g15-toss/plan.ko.md) · [사전 규약](../../../specs/g15-l2/protocol.md)

2026-12-27 기준 개발 브랜치는 dev/g15-l2, 직전 기준은 fd3c72e다. 운영 예약, 운영 설정과 DB, 외부 발행, 주문에는 변경이 없다.

## 구현 경계

- G15_MODE=test와 G15_DISCOVERY=catalog를 동시에 지정한 개발 경로만 기업 목록을 대조한다. 기본 off는 기존 형식과 경로다. compatible은 v4, 기본 test와 shadow는 v7, 새 경로는 별도 v8 DB를 사용한다. 기존 v7 파일에 8번 이관을 자동 적용하지 않는다. shadow에서 네트워크를 쓰지 않는다. observe와 both는 모드 구분용이며 L2-3의 순위 변화 분석은 구현 대상이 아니다.
- scripts/toss의 읽기 경로에 sectors, sector-stocks, stock-meta, rankings를 추가했다. 새 조회는 유효한 캐시 토큰을 요구한다. 실제 시험은 specs/g15-l2/market.mjs의 일회성 어댑터가 기존 토큰을 메모리에서만 읽었다. 갱신·키 복사·계좌 조회를 하지 않는다. 개발판 기본 실행에는 별도 키체인 경로를 유지한다. 개발 토큰이 없으면 공개 조사는 계속되고 조회 공백이 남는다.
- market/scan과 view가 기업별 질문과 직접·인접 경로를 보존한다. run과 research에서 첫 조사 뒤 market/discovery가 질문과 조회 요청을 연결한다. market/catalog는 업종명·동의어와 관측 시각을 대조한다. market/expand가 공개 조사 질문과 로컬 대조 대상을 나눈다. 공개 질문은 경로당 한 기업, 최대 두 기업이다. 명부에만 나온 기업은 검증되지 않은 로컬 조사 대상으로 둔다. 공개 근거가 없는 명단 자체를 모델에게 보내지 않는다.
- memory/008.sql과 memory/discovery는 스냅샷·조회 사유·자료 공백·선택·실행 간 관계를 보존한다. 공개 기사 대조는 로컬 discovery_reviews에서 볼 수 있다. 현재 자동으로 활용하는 근거는 공개 조사, 심층 조사 결과와 최근 일주일의 공개 기사 태그다. 모든 기업의 과거 공시·고객 계약을 내려받는 기능은 없다. 사용자가 허용한 로컬 원문이 별도로 있으면 publicEvidence로 주입할 수 있다.
- 기본 순위, 기업 가설 ID, 전문가 비교, 5·21·63거래일 평가 예약은 유지한다. 기존 2라운드와 반론 한 번의 범위 안에서 추가 조사한다. 새 질문으로만 열리는 라운드는 기존 예산 추정을 사용한다. 개발 비교용 실제 웹 호출은 정기 운영 예산에서 차감하지 않았다. 로그인된 계정의 사용량은 공유한다.

## 비용 없는 로컬 재확인

개발 복제본 루트에서 실행한다. 이 PC에만 남긴 evaluation/g15-l2/base와 저장된 응답, 로컬 캐시가 필요하다. base는 fd3c72e에서 discovery, scripts, specs/investing, radar, package.json을 추출하고 개발 dist를 복사해 만들었다. 네트워크 없이 당시 판단과 실험의 합계를 대조한다.

```sh
node --experimental-strip-types specs/g15-l2/judge.mjs
node --experimental-strip-types specs/g15-l2/replay.mjs
node --experimental-strip-types specs/g15-l2/metrics.mjs
node --experimental-strip-types --test scripts/toss/*.test.mjs discovery/hybrid/*.test.mjs discovery/hybrid/market/catalog.test.mjs
```

실험은 scan → first → baseline 및 branches → market → expanded → judge 순서다. market의 분류표는 최초에 별도로 한 번 읽는다. headline 자료는 headlines.py로 운영 DB의 공개 feed만 읽기 전용으로 추출했다. observations는 점수가 확정된 뒤 실시한 보조 확인이다. --live는 비용이 발생할 수 있으며 동결 자료를 덮어쓰지 않는다. 새 표본의 실험에는 다른 출력 경로를 사용한다. 소스 변경 뒤 기존 확정 점수를 덮어쓰지 않는다.
