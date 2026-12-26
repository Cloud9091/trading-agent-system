# G1.3 · 사건에서 후속 수요 찾기

[**통합 투자 브리핑 · GitHub Pages**](https://cloud9091.github.io/trading-agent-system/dashboard.html) · [로컬 상세본](../../evaluation/g13/dashboard.html) · [전체 설계](../../docs/event-investing-g13-codex-plan.ko.md) · [단계별 계획](../../docs/event-investing-g13-migration.ko.md)

첫 화면에서 AI 핵심 판단, 투자 기회와 잠정 위험 신호를 확인한다. 판단 기준 시각과 시장 자료 수집 시각은 각각 한국 시각으로 표시한다. 아래 상세 분석에서 시장 근거, 산업 조사, 위험 원문, 기업별 가설, 예정 발표와 운영 일지를 펼칠 수 있다. 개별 보고서도 이전 링크에서 열 수 있다.

정기 실행이 끝날 때마다 [대시보드 생성기](dashboard/view.mjs)가 HTML 한 파일에 저장한다. 열어둔 화면에서는 오른쪽 위 새로고침으로 최신 저장본을 읽는다. 이 동작은 모델이나 데이터 API를 호출하지 않는다. 운영 일지와 통합 화면만 다시 만들려면 저장소 루트에서 `node --experimental-strip-types discovery/hybrid/trial.mjs status`를 실행한다.

P0와 P1은 사용자가 공개 사건을 지정하면 핵심 질문 하나를 더 파고드는 비공개 연구 도구다. G1.1 카드나 사전에 준비된 후속 자료를 읽지 않는다. 정기 Radar와 투자 계좌에서 분리되어 있다. 아래 공개용 요약만 Pages로 전달한다.

## 연구 서비스 선택

설정이 없으면 기존 Codex CLI 조사와 ChatGPT 반론·갱신을 유지한다. 다른 서비스로 바꿀 때는 [기존 설정 파일](../../docs/configuration.md) `~/.tauric/tradingagents/config.json`(또는 `TRADINGAGENTS_HOME` 아래)에 다음 `discovery` 항목만 합친다. 일반 대화용 `model`은 그대로 둔다.

```json
{
  "discovery": {
    "provider": "codex"
  }
}
```

| provider | 연결                                                   | 모델 선택                                                                                                 |
| -------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `codex`  | 기존 CLI 로그인과 앱의 ChatGPT 설정                    | CLI 기본값. `discovery.providers.codex.model`과 절대 경로 `discovery.providers.codex.command`로 지정 가능 |
| `claude` | `tradingagents key anthropic` 또는 `ANTHROPIC_API_KEY` | `discovery.providers.claude.model`                                                                        |
| `gemini` | `tradingagents key google` 또는 `GEMINI_API_KEY`       | `discovery.providers.gemini.model`                                                                        |

Claude와 Gemini는 [앱 모델 목록](../../src/models/catalog.ts)의 기본 모델을 사용한다. 모델을 지정할 때는 서비스 접두사 없이 해당 API의 모델 ID만 쓴다. [Claude 웹 검색](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool) 또는 [Gemini 검색](https://ai.google.dev/gemini-api/docs/google-search)과 [구조화 출력](https://ai.google.dev/gemini-api/docs/structured-output)을 지원하는 모델이 필요하다. 검색 횟수는 응답에서 확인한 도구 결과 수다. 과금 건수와 다를 수 있다.

API를 선택하면 조사와 비공개 전문가 분석 입력도 해당 서비스에 전송되고 별도 비용이 발생할 수 있다. 비공개 비교·반론에는 검색 도구를 제공하지 않는다. 정기 작업에는 터미널 환경변수가 전달되지 않을 수 있으므로 앱의 키 저장 기능을 권장한다. 키는 설정 파일에 넣지 않는다. Tauric 자료 연결은 그대로 유지한다.

키를 등록한 뒤 `provider`만 변경하면 다음 신규 조사부터 적용된다. 기존 일일 한도와 완료한 작업을 유지한다. 별도 사전 요청, 자동 유료 전환, 예약 재설치는 없다. 저장된 조사 기록은 `run.mjs --replay`로 다시 읽을 수 있다. CLI 기본 모델의 내부 변경은 자동으로 알 수 없으므로 모델별 실험을 구분하려면 모델 ID를 지정한다.

## 지정 계정과 독립 발굴 비교

[전체 설계](../../docs/event-investing-architecture.ko.md) · [상세 규약](../../docs/event-investing-detailed-design.ko.md) · [실행 모듈](experts/operation.mjs)

운영 파일은 Git에서 제외한 `evaluation/g13/experts/`에 둔다. 기본 설정 파일은 `config.json`이다. `sources` 배열에 `naver_blog:아이디`, `threads:아이디`, `x:아이디` 형식의 실제 영문 식별자를 넣는다. `interval`은 수집 간격(분)이고 기본값은 30이다. 설정 파일이 없으면 이 기능만 쉬고 기존 시장 감시는 계속한다.

- 네이버 공개 RSS와 본문, Threads 공개 프로필을 읽는다. 설치된 Chrome을 임시 프로필로 실행한다. 가져온 이미지에서 macOS Vision으로 글자를 읽는다. 프로필에 일부 게시물만 노출되거나 이미지가 잘릴 수 있다.
- X는 기본값인 `x.mode = "chrome"`에서 프로젝트 전용 Chrome 프로필로 직접 수집한다. 외부 서비스의 수집 파일, 브라우저, API 키를 사용하지 않는다. Mac에서 처음 한 번 아래 로그인 명령을 실행한다. 열린 일반 Chrome에서 X 홈이 보이면 해당 창을 선택해 ⌘Q로 종료한다. 평소 수집은 화면을 띄우지 않는다. 로그인이 만료되면 같은 명령으로 갱신한다.
- X 정기 수집은 `x.interval`(분)을 따르고, 없으면 일반 수집 간격을 따른다. 시험 설정은 60분이며 다른 채널의 시계와 분리한다. `x.trialUntil`에 시간대가 포함된 종료 시각을 지정하면 이후 X 자동 수집만 멈춘다. Mac이 잠들어 놓친 회차는 몰아서 실행하지 않는다.
- Chrome은 계정 간 30초(`x.accountDelaySeconds`), 게시글과 인용 원문을 열기 전 8초(`x.postDelaySeconds`) 기다린다. 계정별 작업 시간 20초에서 대기를 빼고 최대 10개 게시글을 확인한다. 첫 화면의 고정글은 제외한다. 확인한 본문·시각·인용·사진이 저장본과 일치하면 상세 페이지를 다시 열지 않는다. 화면에 보이지 않는 글과 접힌 본문 뒷부분의 변경은 놓칠 수 있다.
- 요청 제한이 감지되면 해당 회차의 나머지 X 조회를 중단한다. 다음 회차는 중단된 계정부터 시작하고 미완료 게시글을 다시 확인한다. 서버가 더 긴 재시도 대기를 명시하면 그 시각까지 기다린다. 비공개 상세 화면에 시험 누적 횟수, 요청 제한과 재사용 건수를 표시한다. 대기를 두어도 [X의 웹 자동화 제한](https://help.x.com/en/rules-and-policies/x-automation)에 따른 계정 제재 가능성이 있다.
- Chrome에서 X 인용 카드 한 단계까지 본문, 작성자, 게시 시각, 이미지와 판독 결과를 계정 본문과 분리한다. 주소가 없거나 긴 인용문은 같은 탭에서 시간 예산 안에 원문을 확인하고 확인한 내용은 재사용한다. 원문을 열지 못하면 보이는 카드 범위만 표시한다. 단순 공유나 이모지를 투자 추천으로 해석하지 않는다. 비공개 화면의 **전문가 글과 독립 분석 → 최근 X 인용글**에서 현재 수집 대상의 최근 인용글 12건까지 볼 수 있다. 수집 대상에서 빼면 기록은 남고 신규 수집과 분석 입력에서 제외된다.
- X 수집 한 회에 전용 Chrome을 한 번 실행하고 기본 탭 하나로 지정 계정을 차례로 읽는다. 함께 수집하는 공개 채널은 같은 브라우저에서 별도 임시 세션을 사용한다. 마지막 X 계정 이후 탭을 닫고 실제로 사라졌는지 확인한다. 다른 채널도 끝나면 브라우저를 닫는다. Mac에서 5초 안에 종료되지 않으면 이번 실행이 만든 것으로 확인한 Chrome 프로세스 그룹만 단계적으로 정리한다. 소유권을 확인하지 못하면 신호를 보내지 않는다.
- 비공개 대시보드의 지정 계정 수집 상태에 X 실행·수집·탭 정리·종료 시간과 프로세스 종료 확인 결과를 표시한다. `expert_state`의 `x/lifecycle`에 마지막 측정값을 남긴다. `normal`은 정상 종료, `SIGTERM`과 `SIGKILL`은 추가 정리 후 종료, `unverified`와 `failed`는 종료 미확인을 뜻한다. `launch-failed`이면 로그인 창이 열려 있는지 먼저 확인한다.
- 계정명이 바뀌면 동일인임을 먼저 확인하고 `sources`에는 기존 키를 유지한다. 예를 들어 `"x": {"mode":"chrome","handles":{"old_name":"new_name"}}`으로 현재 주소만 바꾼다. 계정 설정과 Chrome 프로필은 Git에서 제외한다. 선택적으로 `x.mode`를 `api`로 지정할 때만 `TA_X_BEARER`를 사용한다. `file`을 선택하면 파일 입력만 사용한다.
- `exports`는 선택적 일자별 JSON 폴더다. 최근 6일의 YYYY-MM-DD.json을 읽는다. `inbox`는 별도 파일 하나의 경로다. 두 형식 모두 배열 원소에 source, external_id, published_at, collected_at, text, url을 사용한다. 철회는 withdrawn을 true로 표시한다. `community:`와 `kakao:`는 수동 제공 파일 전용이다. AI 사용을 허용한 글에만 allowAnalysis를 true로 준다.
- 정기 실행은 기존 Mac 연구 예약에서만 한다. 첫 일일 시장 분석 뒤 일반 결합을 시도한다. 토요일 UTC 05시 이후 새 입력이 있으면 같은 공개 자료로 독립 예측과 게시글 추가 예측을 각각 저장한 후 종합한다. 결합 호출에서는 웹을 끄고, 공개 공시를 출발점으로 삼는 P1 검색을 별도로 처리한다. 전문가에서 파생된 기업은 별도 SQLite에 등록한다.
- 저녁 UTC 21시 15분 이후 시세와 비교 기록을 갱신한다. 결과가 미확인인 종목은 대시보드에서 구분한다. 정기 수집·분석은 기존 시험 만료와 함께 끝난다. Mac의 잠자기·로그아웃 중에는 실행되지 않는다.
- 독립과 결합의 차이, 계정별 상태와 실제 원문은 비공개 상세 패널에서 볼 수 있다. 자동 공개본은 계속 공개 시장 판단만 사용한다. 지정 계정 자료를 읽은 실행으로 독립 자료의 캐시나 공개 시장 기록을 덮어쓰지 않는다.

저장소 루트에서 선택한 작업만 실행한다. review·compare·deep은 선택한 서비스의 사용량을 소모할 수 있다.

`x-profile.mjs`는 로그인용이다. `collect-x`는 X 수집과 로컬 화면 갱신만 수행하며 다른 채널의 다음 수집 시각을 바꾸지 않는다.

```sh
node --experimental-strip-types discovery/hybrid/experts/x-profile.mjs
node --experimental-strip-types discovery/hybrid/expert.mjs collect-x
node --experimental-strip-types discovery/hybrid/expert.mjs collect
node --experimental-strip-types discovery/hybrid/expert.mjs review
node --experimental-strip-types discovery/hybrid/expert.mjs compare
node --experimental-strip-types discovery/hybrid/expert.mjs deep
node --experimental-strip-types discovery/hybrid/expert.mjs mark
node --experimental-strip-types --test discovery/hybrid/*.test.mjs specs/investing/*.test.ts
TA_CHROME_TEST=1 node --experimental-strip-types --test discovery/hybrid/x-chrome.test.mjs
```

## 공개 브리핑

두 시험 예약은 실행 회차가 끝나면 [공개용 화면](dashboard/public.mjs)을 다시 생성한다. 운영 화면 조회와 예약 시각 확인만 하는 경우에는 게시하지 않는다. 공개 화면에는 시장 요약, 후보 기업의 조사 상태, 공개 보도 링크와 일정, 간략한 수집 상태가 포함된다. 개인별 사용량, 내부 작업 기록, 원문 증거 저장소와 인증 설정은 내보내지 않는다. GitHub에 게시한 내용은 저장소 이력에 남는다.

[게시 코드](dashboard/pages.mjs)는 민감정보를 검사하고 원격 main에서 임시 인덱스를 만들어 루트의 dashboard.html만 갱신한다. 로컬 스테이징 영역은 사용하지 않는다. 검사 또는 게시 실패 시 이전 배포본이 유지된다. Mac의 로그인과 네트워크, GitHub 인증이 필요하다. 시험 종료 후 정기 게시도 종료되고 최종 공개본은 유지된다.

`node --experimental-strip-types discovery/hybrid/pages.mjs`로 게시 없이 검사하고, 수동 게시 시에만 `--deploy`를 붙인다.

## P4.3~P4.4 · 10거래일 비공개 병행 시험

[운영 일지](../../evaluation/g13/operations.html) · [일정과 예산](ops/plan.mjs) · [두 실행 경로](ops/worker.mjs) · [예약 관리](schedule.py)

2026년 12월 23일 미국 개장부터 2027년 1월 7일 17시 30분 미국 동부 시각까지의 한정 시험이다. [NYSE 일정](https://www.nyse.com/trade/hours-calendars)을 기준으로 12월 24일은 13시 조기 마감, 12월 25일과 1월 1일은 휴장이다. 지정 기간이 끝나면 새 외부 호출은 중지한다. 추가 시험은 거래일과 예약 기간을 다시 정해야 한다. 기존 Radar는 별도 주소로 계속 배포한다.

| 미국 동부 시각                    | 동작                                                                                                                                        |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 거래일 08시부터 마감 1시간 후까지 | 15분마다 헤드라인과 시장 지수를 조회한다. 발표 시각 전 5분, 후 5분과 10분에는 5분 단위로 추가 확인한다.                                     |
| 그 밖의 시간과 휴장일             | 4시간마다 피드를 확인한다. 지연 자료로 당일 급변을 판정하지 않는다.                                                                         |
| 08시 15분                         | 하루 한 번 독립 시장 탐색을 시도한다. 월요일은 주간 우선순위도 다시 정한다. 첫날은 기존 장전 탐색을 사용한다.                               |
| 마감 45분 후                      | 예산이 있으면 새 산업 또는 기존 가설 중 한 건을 심층 조사한다. 긴급 재조사를 우선하고 매 세 번째 거래일에는 대기 중인 기존 가설을 우선한다. |

macOS는 피드와 조사 명령을 각각 5분, 15분 단위로 깨운다. 달력 호출 지연에 대비해 로컬 타이머로 1분마다 예정 시각을 다시 확인한다. 명령은 예정 회차가 있을 때만 외부 호출을 한다. SQLite의 실행 경로와 예정 시각으로 중복을 방지하고 누락된 회차를 현재 결과로 소급 채우지 않는다. 절전·로그아웃 중에는 수집할 수 없다. 당일 장부의 사용량 미확인이나 합산 16만 토큰 도달 시 다음 모델 호출을 보류한다. 개별 호출이 기준을 넘길 수 있고 Radar 사용량은 별도다. 신규 유료 모델과 주문·외부 알림은 사용하지 않는다.

운영 일지에는 피드 응답, 누락, 자료 공백과 급변 감지 지연, 신규 후보 ID와 조사 경로를 남긴다. 지연은 API 수록부터 첫 관측까지다. 10거래일 후 실제 감지 누락·오탐과 조사 비용을 검토한다. 주도 분야 예측 성과는 1~3개월과 3~12개월 시점에 별도로 평가한다.

```sh
python3 discovery/hybrid/schedule.py status
node --experimental-strip-types discovery/hybrid/trial.mjs status
```

두 시험 예약만 해제하려면 `python3 discovery/hybrid/schedule.py stop`을 실행한다. 기간 종료 후 현재 로그인 세션의 타이머는 스스로 중지하고, 시스템에 등록된 예약 파일은 해제 전까지 남는다. 시험 기간 중 재등록은 `python3 discovery/hybrid/schedule.py start`로 한다. 예약 파일에 비밀값을 복사하지 않는다.

## P4.2 · 속보, 위험과 일정 변경

[비공개 변화 추적](../../evaluation/g13/pulse.html) · [실행](pulse.mjs) · [관측 처리](market/track.mjs) · [판별 규칙](market/signals.mjs) · [일정](market/calendar.mjs)

저장소 루트에서 실행한다. 온라인 조회에는 빌드된 Tauric 클라이언트와 기존 데이터 키가 필요하다. 종목이나 사건을 입력하지 않는다.

```sh
node --experimental-strip-types discovery/hybrid/pulse.mjs --online
node --experimental-strip-types discovery/hybrid/pulse.mjs --replay
```

- 첫 온라인 실행은 최근 24시간, 이후에는 직전 정상 시각과 5분 겹치는 구간을 조회한다. 중요 기사와 전체 기사 모두 페이지를 넘기며 읽는다. 45초 또는 종류별 16페이지에 이르면 남은 구간과 커서를 보존해 다음 점검에서 복구한다. 미국 지수·업종 자료도 함께 조회한다. 각 페이지와 시세가 도착하는 대로 SQLite에 기록하고 비공개 `pulse/risk.json`을 갱신한다. 모델과 기업 조사를 기다리지 않는다. 화면은 24시간 내 자료를 우선 표시하며 미해결 과거 위험도 기록에 남는다. 재생은 마지막 저장본으로 화면만 복원한다.
- 제목의 충격 표현과 당일 지수 ±2%, 업종 ±4%를 잠정 점검 기준으로 쓴다. 급등과 급락은 원인을 추론하지 않는다. 기사 목록 등재는 발행 시각과 다를 수 있다. 시세 지연과 기사 상한은 화면에 표시한다. 현재 규칙은 한국어와 영어 중심이며 다른 표현은 놓칠 수 있다.
- 분야별 후보를 `evaluation/g13/pulse/requests/<id>.json`에 P1 입력으로 남긴다. `pulse/active.json`은 마지막 조회 시점의 후보 ID다. 과거 파일까지 일괄 실행하지 않는다. 기업·제품 직접 언급, 데이터센터 투자나 자금 조달 노출에 연결되는 경로만 P2 심층 재조사 대기열에 넣는다. 기존 IR 검토 과정에서 확인한 근거만 기업 판단에 반영한다.
- 일일 시장 탐색에서 일정의 회차·단계별 변경 및 정정 보도를 찾는다. 기존 일정 변경·취소와 기존 신호의 철회에는 같은 발행처의 원문 문구 대조를 사용한다. 문구 일치는 해석의 정확성을 보증하지 않는다. 이전 전망과 최초 결과를 보존한다. 속보 조회는 일정 순위를 재계산하고 추적 기업과 새 후보에서 최대 8개사의 실적 예정일을 하루 한 번씩 대조한다. 기업 일정의 누락은 취소로 해석하지 않는다.
- 상세 브리핑, 위험 기록과 조사 요청은 로컬에 보관하고 정기 실행에서만 공개용 요약을 게시한다. P4.3의 정기 예약, 외부 경보, 자동 매매는 실행하지 않는다.

**실데이터 확인**　2026년 12월 23일 미국 동부 09시 14분과 17분 두 차례에 각각 기사 95건과 96건을 읽었다. 첫 실행에 GLW·AAOI 두 경로를 재점검 대기열에 넣었고 다음 실행에서 중복 요청은 없었다. 두 번째 관측에서 긴급 검토 1건과 산업 조사 후보 8개를 분류했다. 기사 상한으로 과거 일부가 빠졌고 개장 전 지수는 전 거래일 값이라 급변 판정을 보류했다. 일정 변경·철회·조기 발표는 모의 시험으로 점검했다. 신규 모델 호출은 없었다.

## P4.1 · 종목과 사건을 지정하지 않는 시장 브리핑

[브리핑](../../evaluation/g13/market.html) · [조사 지침](prompts/market.ko.md) · [실행 명령](market.mjs) · [설계](../../docs/event-investing-market-watch.ko.md)

```sh
node --experimental-strip-types discovery/hybrid/market.mjs --online
node --experimental-strip-types discovery/hybrid/market.mjs --replay
```

- 새 시장 관찰은 UTC 하루 한 번이다. 온라인 실행에 종목이나 이벤트 인수를 받지 않는다. 최초 입력은 버전별 조사 지침과 기준 시각이다. P1의 CURRENT, P2의 추적 기업, Radar 종목 목록 없이 시작한다. 이후 회차는 이전 시장 판단과 열린 일정을 함께 읽는다.
- 연구 작업자가 주제와 비교 ETF·종목을 고른다. 이후 Tauric의 시장 요약, 선택된 종목의 완료 일봉, 24시간 고영향 뉴스 최대 25건과 거시지표 첫 25개를 독립적으로 대조해 같은 화면에 넣는다. 이 자료는 첫 검색의 결론을 다시 작성하는 데 쓰지 않는다. 장중 가격이나 특정 뉴스의 인과 효과를 산출하지 않는다.
- 일정은 발표 시각과 사전 전망, 판단 조건을 저장한다. 다음 검색에서 같은 키의 결과가 들어오면 공개 전 기록만 비교하고 첫 종가와 다음 종가를 비교 ETF와 대조한다. 일정 미확인과 발표 확인 대기를 구분한다. 원문에서 대조된 짧은 문구만 일치로 표시한다. 제목·URL과 모델의 해석은 별도 검토가 필요한 단서다.
- 기존 watch.sqlite에 [시장 관찰 및 조사 요청](memory/002.sql) 표를 추가한다. 산업 조사 요청은 `evaluation/g13/market/requests/`에 P1이 읽을 공개 사건 JSON으로도 저장한다. 추적·위험 검토 요청은 별도 기록까지다. 자동 후속 조사, 실시간 경보, 정기 예약과 공개 배포는 시작하지 않는다.
- 시장 탐색과 기업 심층 조사를 별도로 집계한다. 합산 16만 토큰은 다음 모델 요청 전 확인 기준이다. 실행 중인 호출의 사용량까지 제한하지 않는다. 같은 UTC 날짜의 재실행과 저장 결과 재생은 외부 요청을 보내지 않는다. 원본 기록과 브리핑은 Git에서 제외된다.

**첫 관찰**　2026년 12월 23일 08시 43분 미국 동부 기준. 기존 시장 관찰 0건에서 뉴스 3건과 미래 일정 3건, 산업 조사 1건과 위험 검토 2건을 기록했다. 뉴스가 반도체에 집중됐으며 일정은 한 기관 자료에 편중됐다. 본문 자동 대조 1건, HTTP 403으로 미확인 4건, 자동 수집 범위 밖 1건이다. 실제 발표 전후의 비교는 다음 관측이 필요하다. 고정 입력을 사용한 비교 로직 시험과 구분한다.

## P2 · 기존 가설 추적

[비공개 가설 추적 화면](../../evaluation/g13/watch.html) · [추적 로직](memory/watch.mjs) · [실제 사례의 원문 목록](memory/aaoi.json)

P1에서 저장된 질문, 기업·제품 단서, 반론, 기각 조건을 불러온다. 같은 원사건에서 나온 기업은 공통 질문을 공유하며 새 근거와 버전은 기업·제품별로 관리한다. 새 발표를 직접 지정하거나 연구 작업자가 한 경로에 대해 후속 발표를 찾도록 실행할 수 있다. 정기 예약은 만들지 않는다.

```sh
# 로컬에서 최초 가설 등록, 만기 반영, 추적 화면 갱신
node --experimental-strip-types discovery/hybrid/watch.mjs

# 주어진 원문을 발표일 순서로 처리
node --experimental-strip-types discovery/hybrid/watch.mjs discovery/hybrid/memory/aaoi.json --online

# 미처리 자료를 읽고 재조사 우선순위가 가장 높은 경로 하나를 웹에서 검색
node --experimental-strip-types discovery/hybrid/watch.mjs --online --deep

# 해당 사례를 실행한 PC에서만 저장한 응답을 임시 DB에 순차 재생
node --experimental-strip-types discovery/hybrid/memory/replay.mjs
```

입력은 `symbol`, `day`(공표일), `url`(공식 원문) 세 필드를 담은 객체나 배열이다. 등록된 기업과 같은 종목 기호의 경로를 찾는다. 원문 앞 7,200자의 영어 날짜·티커·제품 단서를 확인하고 관련 자료만 도구 없는 경량 모델에 전달한다. 모델이 고른 인용은 실제 원문과 대조한다. 짧은 인용 일치로 설명 전체나 계약 관계까지 보증할 수 없다. 영문 약칭이 다르거나 제품명이 문서 뒤에만 있으면 놓칠 수 있다.

- **이력**　`evaluation/g13/watch.sqlite`에 최초 가설과 자료, 직전 버전, 판단 변경 사유, 다음 질문, 사용량을 저장한다. 발표일과 실제 관측 시각을 구분한다. 이전 기록은 소급 변경하지 않는다. 90일과 365일 동안 남은 지지·반대 근거의 조합을 표시한다. ‘기준 유지’는 더할 유효 근거가 없다는 뜻이다. 날짜가 지나면 다음 실행에서 만기를 반영한다.
- **정정**　같은 발표를 다른 사이트에서 제공할 때는 공통 `origin`을 지정할 수 있다. 기본 식별자는 원문 URL이다. 정정은 새 자료의 `replaces`에 기존 sources.id를 넣고 철회는 `withdraw`도 true로 둔다. 해당 경로의 기존 근거만 제외한다. `until`로 자료의 마지막 유효일을 단축할 수 있다. 임의의 뉴스에서 정정 대상을 자동으로 확정하지 않는다.
- **비용과 복구**　UTC 하루 한 사건의 심층 조사, 경량 갱신 최대 8회와 누적 16만 토큰을 다음 호출 전 확인한다. 이미 시작한 요청은 한도를 넘을 수 있다. 웹 도구 사용 수는 CLI에 요청한 횟수와 다를 수 있다. 작업 임대가 끝나면 저장된 응답부터 확인하고 사용 여부가 불명확한 요청은 자동으로 반복하지 않는다. 초기 P0 시험과 외부 Radar의 사용량은 포함하지 않는다.
- **연결 범위**　G0의 연구용 `research@v2` 선언과 `edge.assessed`, `research.completed` 형식을 사용한다. 계좌와 주문에 연결하지 않으며 투자용 가설을 자동 발행하지 않는다.

### 2026년 12월 23일 UTC 실제 자료 시험

P1에서 이미 조사한 AAOI의 1.6T 가설에 [3월 9일 주문](https://newsroom.ao-inc.com/news-releases/aoi-receives-first-volume-order-of-1-6t-data-center-transceivers-from-major-hyperscale-customer/), [11월 5일 증설 지연](https://investors.ao-inc.com/2026-11-05-Applied-Optoelectronics-Reports-Third-Quarter-2026-Results), [11월 24일 800G·레이저 다이오드 계약](https://newsroom.ao-inc.com/news-releases/aoi-announces-multi-year-long-term-agreement-with-tier-1-hyperscale-datacenter-customer/)을 순서대로 추가했다. 입력 파일에는 종목·날짜·주소만 있다. 장기 상태가 기준 유지 → 지지 추가 → 근거 상충으로 바뀌었고 세 번째 자료는 제품이 달라 제외됐다. Codex 후속 조사에서 새 후보는 없었다. 최초의 URL 세 건은 시험용으로 직접 선정했다. 12월에 과거 자료를 추가 수집한 결과이며 당시 선제 예측이나 수익률의 증거로 사용할 수 없다.

## 실행

이 Mac에서 프로젝트 루트를 기준으로 실행한다. 새로 설치했다면 Node 22.22 이상과 프로젝트 의존성, `npm run build`로 생성한 dist가 필요하다. 기본 온라인 실행은 기존 Codex CLI 로그인, 앱의 ChatGPT 연결 및 Tauric 설정을 사용한다. HTML에는 Python 3와 curl, PDF에는 macOS Swift와 PDFKit을 쓴다.

```sh
# 최신 비공개 결과를 네트워크 없이 다시 렌더링
node --experimental-strip-types discovery/hybrid/run.mjs --replay

# 공개 사건 하나를 조사
node --experimental-strip-types discovery/hybrid/run.mjs fiber --online

# 캐시된 두 개발 사례를 비교한다. 신규 심층 조사는 하루 한 사건까지다.
node --experimental-strip-types discovery/hybrid/run.mjs fiber software --online

# 실제 CLI와 HTML, PDF 대조 시험. 저장된 성공 응답은 재사용
node --experimental-strip-types discovery/hybrid/probe.mjs --online

# 외부 호출 없는 회귀 테스트
node --experimental-strip-types --test discovery/hybrid/*.test.mjs
```

새 사건은 아래 구조로 JSON 파일에 저장하고 `fiber` 자리에 해당 경로를 넣는다. 본문과 원문 URL은 외부 검색으로 전송될 수 있으므로 공개 자료만 사용한다. 주소에 로그인 정보나 서명된 쿼리를 넣지 않는다.

```json
{
  "id": "agent-release",
  "day": "2024-11-07",
  "event": "Microsoft Research submitted a paper on the open-source Magentic-One system.",
  "url": "https://arxiv.org/abs/2411.04468"
}
```

`day`는 사건 발생일이다. 조사 기준은 실행한 날의 UTC 날짜다. 과거 사건도 실행 시점에 공개된 후속 자료를 사용한다. 미래 정보가 차단된 과거 시뮬레이션이나 당시 예측 성적에는 사용할 수 없다.

## 조사 과정

1. [기본 실행기](runtime/codex.mjs)가 임시 Git 디렉터리에서 셸·앱·플러그인 등을 끄고 읽기 전용 Codex CLI를 실행한다. 검색 기록이 있어야 실제 웹 조사로 집계한다. CLI 자체의 인증 저장소는 기존 로그인을 사용한다. 도구 기록을 확인하는 방식은 별도의 OS 계정 격리를 제공하지 않는다.
2. [탐색](contracts.ts)에서 지출이 전파될 후보, 다른 설명, 기업 단서와 가장 중요한 질문을 받는다. [조사 흐름](research.mjs)은 질문이 남았을 때 한 번 더 검색한다. 이전 인용 URL은 중복 집계하지 않는다. 같은 보도자료의 다른 URL은 완전히 판별할 수 없다.
3. [원문 대조](documents.mjs)는 허용한 호스트에서 짧은 문구를 찾아 위치를 기록한다. 대소문자·공백·구두점을 정규화한 위치이며 PDF는 첫 100쪽의 텍스트를 처리한다. 문장 전체의 의미나 표의 수치는 자동으로 보증하지 않는다. 접근 차단은 미확인으로 남긴다. [재무 대조](finance.mjs)는 Tauric의 공시 시각 기준 연속 두 분기를 사용한다. SEC 본문에 접근할 수 없으면 같은 기업과 접수 번호의 공시 구역을 대조할 수 있다.
4. [반론 검토](review.mjs)는 원사건, 첫 질문, 대조된 구절, 전사 재무를 새 대화에 전달한다. 가설 작성자의 결론과 미확인 인용은 제외한다. 별도 검색을 하지 않으므로 독립적인 출처 확보와는 구분한다.
5. [보고서](report.mjs)는 산업 추적·보류·기각의 이유, 반론과 다음 관측, 두 기간의 촉매, 기업별 실적과 자료 공백을 표시한다. 주가 선반영, 매매, 장중 위기 대응은 이 단계의 기능 범위 밖이다.

## 실행 한도와 재현

- 수동 요청당 지정된 사건을 하나씩 처리한다. 사건당 조사 최대 2회, 별도 반론 1회다. 한 회에 원문 2개와 기업 2곳까지 대조한다. 검색 도구 사용은 2~3회로 요청하며 실제 호출 수를 따로 기록한다. 사용량이 누락되면 후속 검색을 생략한다. 조사 호출당 170초, 사건당 10분을 기준으로 남은 시간 안에서 후속 요청을 줄인다. 인증·한도 오류 시 유료 API로 전환하지 않는다.
- `--online`이 없으면 외부 요청을 보내지 않는다. 매번 새로 보려는 경우에도 같은 날 동일한 조사 요청은 성공 응답을 재사용한다. P2는 비공개 SQLite에서 일별 모델 요청과 추적 작업의 임대를 관리한다. 새 조사일에는 계정 한도를 다시 사용한다.
- `evaluation/g13/`의 cache, runs, CURRENT, report.html은 Git에서 제외된다. 조사 결과와 실행 시각은 내용 해시별 JSON으로 보관한다. `--replay`는 마지막 보고서의 JSON만 읽는다. 사건 이름을 지정한 오프라인 조립은 해당 날짜의 캐시를 사용하므로 원문 읽기 실패 사유가 달라질 수 있다. 전체 검색 실패 시 이전 보고서를 유지하고 별도 실패 기록을 남긴다.
- 개발 사례 두 건에서 Codex 검색 4회에 웹 도구 12회, 새 입력 56,646토큰, 캐시 입력 150,932토큰을 기록했다. 별도 반론과 P0 시험은 이 수치에 포함되지 않는다. 비용 금액과 인증 갱신 여부는 확인하지 않았다.
