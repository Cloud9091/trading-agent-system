# G1.5 · 토스 연동 소규모 시험을 다시 확인하는 방법

[시험 결과](../../docs/investing/g15-toss/results.ko.md) · [규약](protocol.md) · [보충 검사](stress.md)

development-g15에서 다음 명령을 순서대로 실행한다. 원본은 이 컴퓨터의 Git 제외 대상인 evaluation/g15-toss에만 있다. 아래 명령은 API 조회와 모델 호출을 하지 않는다. 기존 답변을 읽어 파생 집계만 다시 쓴다.

```sh
node specs/g15-toss/coverage.mjs
node specs/g15-toss/adjacent.mjs
node --experimental-strip-types specs/g15-toss/run.mjs --offline
node specs/g15-toss/stress.mjs --offline
node --experimental-strip-types specs/g15-toss/audit.mjs
```

- 최초 실행은 가상 자료와 G1.5 관련 코드의 지문을 고정했다. 모델 호출을 재개할 때는 응답이 이미 있는 요청을 건너뛴다. --offline을 빼면 누락된 요청이 로그인 사용량을 소비한다. 기존 응답과 마감을 유지하려면 --offline을 사용한다.
- coverage와 adjacent의 --fetch는 저장 파일이 없을 때만 동작하는 이 PC의 일회성 실측 경로다. 읽기 전용 캐시 토큰을 사용한다. 앱의 정상적인 개발용 인증이나 운영 수집기로 연결하지 않는다. 다른 날 재조회하면 다른 표본이므로 최초 결과의 입력을 대체하지 않는다.
- audit는 동결 원본 해시, 응답 수와 지문을 확인하는 run·stress 이후에 실시한다. 최초 --save는 비어 있는 경로에만 decisions.csv를 생성한다. 다음부터는 저장본과 대조한다. csv의 회사 번호는 가상 입력에서 1부터 세며, key.json은 배열 인덱스라 0부터 센다. f와 r은 화면에 제시한 검색 요약의 정순과 역순이다.
- 모델 결과를 변경하지 않기 위해 최초 코드의 해시는 그대로 보존한다. L2 개발로 원래 코드가 바뀌면 이 시험 시점의 개발판에서 오프라인으로 확인한다. 새 코드에는 별도 응답 디렉터리와 새 문항을 사용한다.
