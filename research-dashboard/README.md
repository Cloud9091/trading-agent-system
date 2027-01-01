# 투자 연구실

[연구 페이지](https://cloud9091.github.io/trading-agent-system/research.html) · [화면 설계](../docs/redesign/research-dashboard.ko.md)

이 Mac의 사용자 LaunchAgent `local.tradingagents.research.pages`가 로그인 후 300초 간격으로 실행된다. PC가 잠들어 있으면 깨어난 후 다시 확인한다. 공개본 내용이 바뀔 때만 원격 main의 research.html 한 파일을 갱신한다. 배포에 실패하면 이전 성공 해시를 유지해 다음 주기에 재시도한다. 기존 분석 예약과 운영 대시보드는 독립적이다.

## 입력과 표시

- G1.6은 개발 복제본의 시험 일정 및 읽기 전용 DB와 trial.jsonl을 사용한다. 기존 수동 점검 4회 외에 `rehearsal: true`로 기록된 예약 예행도 완료 상태와 저장된 브리핑이 모두 확인되면 회차 목록에 추가한다. 점검과 예행은 정식 10거래일 집계에서 제외한다. 이후 수동 실행은 자동 공개하지 않는다.
- 최초 10거래일의 결과는 예약된 거래일에 연결한다. G1.3 비교는 같은 미국 날짜의 G1.6 시작 시각 이전에 저장된 마지막 공개 시장 판단을 사용한다. 전문가 글 및 개인 반응은 분석하지 않는다. 공개 검사에서는 제외할 계정 이름만 확인한다.
- **어떤 회사인가**는 처음 보는 기업을 짧게 소개한다. intros.mjs가 정기 갱신 때 완료된 회차의 조사 내용만 Codex에 한 번 보내 회사가 하는 일, 지금 보는 이유, 기회, 위험을 쉬운 말로 줄인다. 새로 검색하지 않고 G1.6의 질문, DB, 선정에 영향을 주지 않는다. 결과는 evaluation/research-dashboard/intros.json에 보관해 다시 만들지 않는다. 회차마다 최대 3번 시도한다. 소개를 만들지 못하거나 공개 검사에 걸리면 소개만 빼고 게시한다. 수동 점검 4회에는 붙이지 않는다.
- **선정 과정**은 심층 조사한 기업마다 어디에서 찾았고 왜 조사했으며 왜 소개·관찰·보류했는지 한 줄로 보여준다. 찾은 경로는 기록에서 바로 읽고, 나머지는 회차에 저장된 선정 이유와 결과를 Codex에 한 번 더 보내 줄인다. 검색, 보관, 재시도, 공개 검사 방식은 어떤 회사인가와 같다.
- G1.5는 종료 실험의 집계 결과만 포함한다. 새 탭은 experiments.mjs에 등록한다. 종료 시험은 archive 형태로 질문, 결과, 설명, 표와 한계를 전달한다. 새로운 형식은 readers/에 읽기 전용 변환기를 추가하고 view.mjs의 화면과 연결한다. 기존 시험이 끝나도 원본을 옮기기 전에는 종료 요약을 먼저 고정한다.
- 정식 후보의 최초 등록 후 21·63거래일 관측은 outcomes.mjs에서 계산한다. 최초 등록 이후 첫 미국 정규장 종가를 기준으로 조정 종가를 비교한다. 5개 비교 기업의 가격이 모두 있지 않으면 대조군 수익률을 비운다. 유효 표본이 쌓인 뒤부터 표시한다. 마지막 등록 이후 140일까지만 가격 자료를 갱신한다.
- 공개 결과, 로컬 상세판, 배포 기록은 evaluation/research-dashboard/에 있다. local.html에는 회차별 사용량이 포함된다. 원본 DB, 로컬 상세판, 배포 로그를 공개 저장소에 추가하지 않는다.

## 확인 명령

프로젝트 루트에서 실행한다. build는 로컬 출력만 만들고 deploy는 변경된 공개본을 배포한다. sync는 정기 갱신과 같은 동작을 한다.

```sh
node --test research-dashboard/dashboard.test.mjs
node research-dashboard/main.mjs build
node research-dashboard/preview.mjs
node research-dashboard/main.mjs deploy
node research-dashboard/preview.mjs public
python3 -B research-dashboard/schedule.py status
```

설치와 해제는 각각 schedule.py install, schedule.py remove로 진행한다. 해제해도 이미 게시한 연구 결과와 기존 운영 예약은 유지된다.
