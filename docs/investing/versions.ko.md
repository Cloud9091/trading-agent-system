# 투자 시스템 버전 안내

운영 코드는 [main](https://github.com/Cloud9091/trading-agent-system/tree/main)에 있다. 신규 스윙 발굴 실험은 [dev/g14-d2](https://github.com/Cloud9091/trading-agent-system/tree/dev/g14-d2)에서 진행한다. 실험 결과에 따른 운영 전환은 별도 작업이다.

## 버전 찾기

아래 태그는 2026년 12월 26일 보관 중이던 소스를 구현 단위로 나눠 등록한 기준점이다. 당시 배포본의 날짜별 복원으로 해석하면 안 된다. 상위 TradingAgents 패키지 버전과 별도로 관리한다.

- [invest/g0](https://github.com/Cloud9091/trading-agent-system/tree/invest/g0)에서 계약과 검증 규칙을 확인한다.
- [invest/g1](https://github.com/Cloud9091/trading-agent-system/tree/invest/g1)에는 최초 사건 발굴과 평가 코드가 있다.
- [invest/g1.1](https://github.com/Cloud9091/trading-agent-system/tree/invest/g1.1)은 수요 전파와 반증을, [invest/g1.2](https://github.com/Cloud9091/trading-agent-system/tree/invest/g1.2)는 기업별 심층 조사를 추가한다.
- [invest/g1.3](https://github.com/Cloud9091/trading-agent-system/tree/invest/g1.3)은 운영 기준본이다. 시장 탐색, 가설 이력, 모델 선택, 전문가 수집, 정기 실행, 공개 대시보드를 포함한다.
- [archive/g1.4-demo](https://github.com/Cloud9091/trading-agent-system/tree/archive/g1.4-demo)는 철수한 초기 시연의 소스 보관용이다. 정기 실행에 사용하지 않는다.
- [invest/g1.4-design](https://github.com/Cloud9091/trading-agent-system/tree/invest/g1.4-design)은 [개정 설계](README.ko.md)와 과거 시장 재생 도구를 포함한다.
- [invest/g1.4-d2](https://github.com/Cloud9091/trading-agent-system/tree/invest/g1.4-d2)는 D0~D2 개발판이다. [운영 기준과 비교](https://github.com/Cloud9091/trading-agent-system/compare/invest/g1.4-design...invest/g1.4-d2)할 수 있다.

## 관리 방법

- 자동 배포가 생성하는 dashboard.html과 sector-radar.html은 main의 공개 이력이다. 구현 이력은 아래 명령으로 볼 수 있다.
- 개발 작업은 별도 작업 트리에서 진행한다. 코드와 관련 테스트를 함께 커밋하고, 공개 가능한 단계에만 새 태그를 붙인다. 기존 태그는 이동하지 않는다.
- 과거 소스를 확인할 때는 빈 경로를 지정해 별도 작업 트리로 연다. 실행 중인 폴더에서 과거 버전을 체크아웃하면 현재 서비스와 로컬 데이터에 영향을 줄 수 있다.

```sh
git fetch origin --tags
git log --oneline --decorate origin/main -- discovery specs/investing docs/investing radar/pages.mjs
git diff --stat invest/g1.4-design..invest/g1.4-d2
git worktree add --detach ../invest-g13-review invest/g1.3
```

## 공개 범위

evaluation의 swing-replay-2y, blind-replay, narrative-replay, regime-replay는 순서대로 과거 시장 재생, 시점별 기업 선정, 사건 해석, 시장 국면 평가에 사용한 소스다. 개발 브랜치에는 evaluation/d2/ab의 비교 스크립트도 있다. 일부 스크립트는 별도 보관한 입력, 기준본과 로컬 디렉터리 구조가 필요하다. 원자료와 개인 설정이 필요한 실험은 새로 복제한 저장소만으로 재현할 수 없다.

설계 문서에서 evaluation 아래로 연결되는 개인 보고서와 실행 기록은 로컬에서만 열린다. 개인 계정, 브라우저 프로필, 인증 정보, 전문가 원문, 모델 응답, 데이터베이스, 계좌 기록, 첨부 이미지는 저장소에 넣지 않는다.
