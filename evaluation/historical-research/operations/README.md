# 운영판 연속 구간 시험

[설계](../../../docs/investing/replay-operations.ko.md) · [O0~O8](../../../docs/investing/replay-workplan.ko.md) · [1차 결과](../../../docs/investing/replay-sample.ko.md)

이 디렉터리는 개발용 복제본의 evaluation/historical-research 아래에 있다. 현재 워크스페이스의 G1.3 작업 트리, 빌드 및 node_modules를 사용하는 로컬 실행기다. 실험별 사본은 data/A, data/B에 두고 Git에서 제외한다. 원본을 읽는 위치는 inputs.py의 ROOT다. 운영 저장소 바로 아래에 같은 경로로 파일을 옮길 때에는 ROOT가 올바른지 먼저 확인한다. 실제 호출에는 운영 계정의 할당량이 소모된다.

## 실행 단위

- sample.py가 고정한 두 표본만 run.py에서 실행한다. 선정용 날짜는 도구에 전달하지 않는다. A와 B의 구간 경계 및 현재 시각은 스케줄러에만 준다. 구간마다 최초 상태는 빈 장부다.
- inputs.py는 과거 보관 자료의 수신 시각, 당시 저장한 시세 일부, 현재 설정의 허용된 관찰 계정에 대응하는 내보내기 판본을 준비한다. 이 환경에서는 개인 보관 파일을 해석하는 로컬 리더가 필요하다. 실시간 수집기를 실행하지 않는다.
- history.py는 뉴스 원천을 Player의 dated 등급까지 시간순으로 FTS에 넣는다. 검색은 조사 시작 시각에 고정하고 다음 검색 세션에서만 인덱스를 전진시킨다. archive_scan에는 종목 인수가 없다. 검색과 열람은 모델이 선택한다. 과거 날짜로 되감으려면 새 실험 사본을 써야 한다.
- snapshot.py는 파일 해시를 남기고 운영 소스 복사본에서 시계, 타이머 경계, 공급자, 출력 목적지만 연결한다. 복제본의 별도 DB가 있으면 덮어쓰지 않는다. 운영 설정에서 Codex 이외의 조사 공급자가 선택되면 이번 실행기는 시작하지 않는다. 기존 보조 반론 호출은 원래 설정 경로를 사용한다.
- run.py는 각 구간에서 pulse·research 두 프로세스를 유지한다. 각 분마다 trial의 동작을 호출한다. 외부 배포 대신 원래 공개 HTML 검사까지 실행하고 로컬에 기록한다. 실제 발표 시각이 추가되면 운영 시간표가 추가 호출을 결정한다. 대기 중인 타이머는 같은 분을 중복 처리하지 않는다.
- measure.py는 장부, 화면 검사, AI 실제 영수증과 관찰 기록을 집계한다. audit_search.py는 매 검색을 새 인덱스에서 다시 실행하여 모델에 반환한 내용의 해시를 대조한다. 테스트와 채점 코드는 모델에 제공하지 않는다.

## 로컬 명령

아래의 첫 실행 단계는 새 실험 전용이다. 이미 채워진 디렉터리에서는 tests.py 이후 검증 단계만 실행할 수 있다. 개인 자료, 로컬 설정, 로그, DB 및 모델 원응답은 공유하지 않는다.

```sh
python3 -B sample.py
~/investment-agent-system/.venv/bin/python -B inputs.py A B
python3 -B history.py prepare A B
python3 -B snapshot.py A B
python3 -B run.py A B
python3 -B tests.py
node --no-warnings --experimental-strip-types compare.mjs
python3 -B audit_search.py A
python3 -B audit_search.py B
python3 -B measure.py --brief --final
```

두 구간은 별도 프로세스로 동시에 돌릴 수도 있다. 같은 구간의 실행 중에는 입력을 다시 만들거나 prefix를 앞당기지 않는다. 자동 재시작·다른 공급자 대체는 지원하지 않는다. ticks.csv에는 실제 기동과 앞 작업이 차지한 분이 모두 남는다. 완료 전에는 measure.py --brief로 진행 상황만 읽는다.

## 결과 해석

시장 감시는 보관된 편집 헤드라인, 웹 캡처와 발표 피드를 사용한다. 기술·정치 기사 모음과 WARC, wire, NASA, Fed, BEA, BLS의 공개본이 해당한다. GKG·SEC 색인과 연방 관보 등을 포함한 전체 dated 자료는 AI 검색에 제공한다. 원 서비스의 기사별 중요도, 종목 주석, 스토리 묶음, 발표 예상치, 장중 호가를 복원하지 못했다. 중요 기사 요청은 명시적으로 실패한다. 원본의 재시도·상태 분류·대체 경로가 이 실패를 처리한다. 시세는 당시 종가 기반 대용치이며 현재 시점까지 소급 조정된 과거 가격과 현재 분류표가 개입할 수 있다. 기업 공시 API는 기존 known_at 조건과 응답 검사를 그대로 거친다.

운영 채널별 실시간 접속·인증·다운로드·전송 지연, OCR 원본, 외부 배포, 계정 장애, 장기 중단 후 재개까지 입증하지 않는다. 두 프로세스는 같은 시각의 DB를 공유하므로 경합 순서는 OS에 따라 달라진다. 원시 검색 결과의 재현과 확률적 모델의 판단 재현은 구분한다.

## 대조와 결과 열람

- tests.py는 원본 고정 시험과 격리한 복제본의 시험, 달력과 작업 선택 코드 경계를 검사한다. 12월 시범 시험의 시계는 원래 날짜로 맞추고 웹 성공 이벤트를 과거 도구 이벤트로 바꾼다. 실제 표본의 시계는 parity.mjs에서 따로 대조한다.
- compare.mjs는 기록된 실제 시장 입력을 운영 원본과 사본의 같은 함수에 넣어 브리핑 후속 작업, 기사 평가, 순차 위험 계산을 대조한다. 별도 모델 응답의 동일성을 강제하지 않는다.
- check_preview.mjs는 B구간의 차단 기록을 조사한다. 당시 브리핑과 감시 기록을 재구성해서 금칙어의 영향을 로컬 메모리에서만 확인한다. 공개 송신 경로가 없다.
- 완료 후 python3 -B table.py로 문서용 집계표를 얻고 python3 -B daybook.py로 data/first-report.html을 만든다. 전자는 집계만 포함하며 후자는 로컬 열람 전용이다.

## A·B 단일 변경 비교

[실험 조건과 판정](../../../docs/investing/replay-improvements.ko.md)

기준은 최초 A·B 실행과 당시의 data/reference다. 새 실행은 data/v2 아래에만 기록한다. 기존 사본에 이어서 돌리거나 이미 있는 결과를 덮어쓰지 않는다. 처음부터 재현할 때에는 보존한 최초 시험 환경을 별도 작업 공간에 두고 data/v2가 비어 있는 상태로 시작한다. macOS에서 cp -c를 사용하므로 같은 APFS 볼륨을 쓴다.

1. 이 디렉터리에서 `python3 -B seed_variants.py`로 두 구간 직전의 기본 검색 인덱스를 만든다.
2. 원문 보강판에만 추가 자료가 필요하다. 보존한 data/v2/sources를 쓰거나 `python3 -B restore.py news`와 `python3 -B restore.py release`를 실행한다. 재수집하면 개정·삭제로 자료가 달라질 수 있다. filing_text.py는 선택적인 SEC 보조 수집기다. 이 시험에서는 접근 거절로 추가 자료가 없었다. `python3 -B supplement.py`와 `python3 -B enriched.py prepare`로 시점별 자료와 색인을 고정한다.
3. ARM은 discovery, budget, source 중 하나다. `python3 -B variants.py prepare ARM A B`와 `python3 -B tests.py ARM`을 실행한다. `node --test variants.test.mjs`는 추가 단위 시험이다.
4. `python3 -B variants.py run ARM A`와 `python3 -B variants.py run ARM B`는 실제 모델을 호출한다. 구간마다 별도 프로세스로 실행한다. 각 판이 모두 종료된 뒤 다음 판을 시작한다. 같은 시점의 정보여도 응답과 실행 시간은 달라질 수 있다.
5. `python3 -B validate_variants.py ARM`은 모델을 호출하지 않는다. 최초 해시, 변경 파일 범위, 일정과 분 단위 진행, 과거 검색 재생, 읽기 시점과 원본 판단 함수의 일치를 점검한다. 자료가 없는 실행, 예산에 따른 보류, 공개용 미리보기 검사 실패는 결과에 남긴다.
6. 세 판 검증 후 `node --no-warnings --experimental-strip-types paired.mjs`, `python3 -B supply_counts.py`, `python3 -B comparison.py`를 실행한다. 고정 인용 대조와 본문 수는 모델 판단에서 분리한다. data/v2/comparison.html은 로컬 전용이며 DB, 응답, 개인 자료와 함께 Git과 배포 대상에서 제외한다.
