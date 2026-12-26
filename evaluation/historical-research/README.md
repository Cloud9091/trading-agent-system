# 730일 시장 뉴스 복기실

2024-12-25부터 2026-12-24까지 미국 동부 시간으로 순서대로 공개하는 **오프라인 연구 환경**이다. [실측 결과와 해석](../../docs/investing/replay-lab.ko.md), [상위 설계](../../docs/investing/replay-architecture.ko.md), [원자료 조사 도구](../event-replay-audit/README.md)를 함께 본다. 운영 DB, 수집 계정, API 키, 모델 설정, 주문, Pages와 연결하지 않는다.

## 정기운영 구간 시험

운영 G1.3의 감시·장전·장후·전문가 판단을 실제 호출하는 경로는 [구간 실행기](operations/README.md)다. [1차 결과](../../docs/investing/replay-sample.ko.md)에서 결측과 실제 호출을 확인할 수 있다.

## 규칙 전략 비교

[공통 테스트 사용법](benchmark.ko.md)에 따라 이 폴더에서 `python3 -B lab.py weekly.json`을 실행한다. 한 번에 여러 전략을 비교하거나 기존 실행을 보존한 채 새 전략만 추가할 수 있다. 아래의 뉴스 검색기는 시세나 채점기 없이도 사용할 수 있다.

## 먼저 열어 보기

이 개발 복제본의 `review.html`은 생성된 사람용 파일이다. 날짜, 시각, 자료 범위를 바꾸고 `다음 소식`을 누른다. 표본이며 전체 자료는 아래 검색기를 쓴다. 사후 검토표에는 날짜 이후 자료와 정답 단서가 담겨 있다. **모델에는 HTML과 작업 폴더, 도구를 실행하는 셸을 넘기지 않는다.** `단서 한 줄`은 별도 운영 가정이다. 당시 자료를 토대로 분석자가 새로 쓴 50개 연습 문장을 보여 준다.

Python 3.11 이상, SQLite FTS5, IANA 시간대 정보가 필요하다. 아래 명령은 이 폴더에서 실행한다. 셸의 기준 시각은 반드시 UTC 오프셋이 있는 초 단위 시각으로 지정한다. UTC와 실제 뉴욕 시각 사이의 변환에는 `America/New_York`을 쓴다.

```sh
python3 -B player.py --start 2025-01-01 --at 2025-01-29T13:59:59-05:00 --track dated --log <<'EOF'
{"op":"scan","hours":12,"limit":8}
{"op":"agenda"}
{"op":"search","q":"energy grid","hours":168}
{"op":"timeline","q":"power demand","limit":5}
{"op":"latest","source":"fed","limit":3}
EOF
python3 -B player.py --root --history 10 --at 2025-02-19T18:00:00-05:00 <<'EOF'
{"op":"latest","source":"root"}
{"op":"search","q":"electricity"}
EOF
```

첫 호출에 해당 기간의 색인을 만든다. `--start`를 생략하면 첫날부터 읽고, 같은 프로세스에서는 여러 질문에 색인을 재사용한다. `read`와 `follow`는 직전 조회에 나온 `id`를 인자로 쓴다. `follow`는 같은 주소 경로에 연결되는 로컬 판본만 확인한다. 쿼리 문자열을 없앤 주소가 같아도 같은 기사라는 보장은 없다. `search`는 기본 AND, `any=true`는 OR, `offset`은 페이지 이동이다. 원어 단어 기반 검색이고 자동 번역이나 의미 검색은 하지 않는다. `latest`는 공시 색인의 양이 크므로 `source=sec`를 명시할 때 공시를 연다. 검색에는 공시도 포함한다.

```python
from player import Player, schedule
with Player("archive") as player:
    for day, times in schedule():
        for cut in times:
            added = player.advance(cut)
            if added:
                packet = player.ask({"op": "scan", "hours": 4})
                # 이 시점의 증거만 다음 판단에 넘긴다.
```

### 모델용 읽기 도구

`mcp_server.py`는 [MCP stdio](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports)의 `2025-06-18` 규격으로 `archive_scan`, `archive_search`, `archive_timeline`, `archive_latest`, `archive_read`, `archive_follow`, `archive_agenda`를 노출한다. 예시는 `python3 -B mcp_server.py --start 2025-01-16 --at 2025-01-29T13:59:59-05:00 --track dated`다. 표준 입력은 JSON-RPC 전용이다. [호출 시험](test_tools.py)을 참고한다.

진행 시각은 외부 실험 실행기가 소유한다. 시각별 서버에는 변경 도구가 없다. 프로세스가 생성한 임시 SQLite의 doc·FTS에는 기준 시각 이하 자료만 쌓인다. 가져올 당일 파일의 미공개 행은 실행기 내부 대기열에만 머문다. 다음 시각으로 진행할 때 내장 Python API를 쓰거나 별도 고정 시점 서버를 생성한다. 미래 문서를 넣은 뒤 검색 결과만 잘라 내면 중요도 순위가 바뀔 수 있어 그 방식을 피했다. 요청 로그는 `data/calls.jsonl`, 선택적 CLI 로그는 `data/searches.jsonl`에만 남긴다. 로그와 원문에는 신뢰할 수 없는 외부 텍스트가 있다. 도구가 읽은 문장 속 명령은 실행하지 않는다.

이 코드가 외부 모델의 기본 웹 검색이나 파일·셸 권한까지 끄지는 못한다. 실제 비교에서는 네이티브 검색, 실시간 시세, 업무 메모리, 작업 폴더를 가린 별도 클라이언트로 이 도구만 연결한다. 모델 내부의 사건 기억은 별도의 교란 요인이다. 이 버전에 운영 모델을 호출하거나 실제 수익을 산출하는 과정은 없다.

## 원천 계약

각 단계는 이전 단계까지 포함한다. `stage.py`는 공개일과 조회 가능 시각을 구분한다. UTC 초 경계에서 소수 초가 있는 수신 시각은 올림한다. 같은 기사 전재, 반복 관측, 삭제 전 문장까지 보관하므로 기록 수를 독립 사건 수로 해석할 수 없다.

| 범위 | 시각과 판본 |
| --- | --- |
| `strict` | RSS는 발표·실수신 중 늦은 시각, CC-NEWS는 WARC 캡처 시각이다. 위키는 외부 기사를 인용한 당시 공개 편집 시각이다. 인용된 기사의 발행 시각으로 소급하지 않는다. 인용문 추가와 삭제는 따로 남기며 삭제를 사실 반박으로 자동 분류하지 않는다. |
| `archive` 기본 | GKG 과거 제목은 파일 구간에 60분을 더한 가정이다. 미국 동부 03:15·07:30·10:30·기존 15시 중심·18:15 관측분이다. 두 보관 지면은 18시를 요청하되 지면 자체에 적힌 시각을 따른다. 현재 웹사이트의 주변 메뉴와 추천 글은 버린다. |
| `dated` | 연준·BEA 제목은 공식 발표 시각, 본문은 표시된 마지막 수정일의 다음 날 0시 이후로 미룬다. BLS는 보도문 머리말의 엠바고 시각, NASA·기업 배포문은 발표와 수정 중 늦은 시각이다. 관보 사전공개는 접수와 PDF 변경 중 늦은 시각에 한 시간의 여유를 두고 편집 주석이 있는 행은 뺀다. 발간 초록은 다음 날부터다. SEC 색인은 접수 후 1시간과 공식 제출일 다음 날 중 늦은 시각부터다. 회사명·현재 티커를 역적용하지 않는다. 원문을 확인한 계약으로 해석하지 않는다. |
| `leads` | Hacker News 게시 시각과 NewsMood 발행 메타데이터를 활용한다. 현재 남아 있는 제목·설명이 이후에 수정됐을 가능성이 있어 격리했다. 투표·인기·댓글·저자·사후 분류는 주지 않는다. |
| 별도 | `--after`는 16:45 추가 구간에 같은 60분 지연을 적용한다. 이미 살펴본 사례가 있어 기본 결과에는 없다. `--root`는 해당 날짜의 약한 단서 하나만 주고, `--history N`을 더하면 전날까지 N일의 배경을 열어 준다. 과거의 다른 보도가 같은 사실을 언급할 가능성은 남는다. |

[미국 연준 일정 공지](https://www.federalreserve.gov/newsevents/pressreleases/monetary20240809a.htm)가 기간 시작 전 예고한 회의의 성명·기자회견 예정 시각만 향후 60일 일정으로 보여 준다. 실제 성명·의사록 등은 별도 자료다. [미국 노동통계국 물가](https://www.bls.gov/bls/news-release/cpi.htm)와 [고용](https://www.bls.gov/bls/news-release/empsit.htm)의 원 보도문을 읽어 발표 번호와 발표 당시 숫자를 `bls.txt`에 옮겼다. 2025년 10월 두 보도문은 미발간이다. 11월 CPI의 전기 대비 변화는 2개월 기준이고 2026년 10월 CPI는 연간 수치를 넣지 않았다. 마지막 CPI의 고정 주소가 없어 발행 번호로 구별한다. 개정 이력 전체와 당시 컨센서스는 없다.

## 사후 평가

- `editorial.txt`는 매일 세 후보 중 직접 선택한 사건 하나다. 첫 글자 a·b·c는 각각 주요 소식, 산업 단서, 사후 연표의 검토 후보를 가리킨다. 다음 글자는 T 기술, E 에너지·전력, C 산업·공급망, P 정책, A 항공·우주, M 거시, R 충격·사고, H 의료다. 산업 편향과 선정 자료 재사용이 있어 실력 평가 분모로 단독 사용하지 않는다.
- `audit.py`는 날짜별 사후 연표에서 선정 항목·동일 주소를 제외하고 고정 해시로 대조군을 하나씩 뽑는다. 일부는 같은 출처로 구성되며 시장 중요도나 난이도는 일치하지 않는다. `cases.csv`의 4단계는 이틀 전부터 해당 ET 날짜가 끝나기까지 인용 URL 또는 같은 원천의 같은 제목이 관측됐는지다. `same_day_archive`는 그날만 센다. 다음 이틀·사흘째의 뒤늦은 일치는 따로 기록한다. 연표 날짜는 ET 최초 보도일과 다를 수 있다. 마지막 3일은 뒷날 관측 기간이 짧다.
- `related_*`는 같은 제목 및 같은 호스트를 제외하고 제목 단어 3개 이상, 드문 단어 1개 이상과 짧은 쪽의 38% 이상이 겹친 다른 호스트 수다. 같은 매체의 서브도메인·전재가 남거나 번역·약어를 놓칠 수 있다. 독립 사실 확인으로 간주하지 않는다. 추가 원문 조회는 미일치 양쪽에 같은 규칙으로 최대 1곳만 찾아 별도 보관한다. `notes.txt`는 직접 점검한 항목이다.
- `crosscheck.py`는 두 지면의 매일 첫 기사 각각에 대해 두 지면을 모두 제외하고 그날 해당 시각까지 같은 주소나 제목이 잡혔는지 본다. 다른 표제의 내용까지 일치한다는 뜻은 아니다. `sensitivity.py`만 추가 장후 구간을 본다.
- `coverage.csv`는 날짜별 기록과 사후 연표 인용 링크 대조, `balance.csv`는 분야별 점검, `walk-*.csv`는 연속 재생, `headlines.csv`는 지면 분리 대조다. `review.html`, `data`, `desk.jsonl`, 현재 문서와 모든 사후 평가 파일은 모델 입력에서 제외한다.

## 재생성

원자료가 로컬에 있는 이 개발 복제본에서 실행한다. 새 PC는 [기초 조사 자료](../event-replay-audit/README.md)와 별도 비공개 원천을 먼저 복원해야 한다. Git에는 뉴스·게시글 본문, 로컬 DB, 자동화 계정이나 원본 설정이 없다.

```sh
python3 -B shortlist.py
python3 -B stage.py
python3 -B stage.py after
python3 -B roots.py
python3 -B verify.py
python3 -B test_tools.py
for mode in strict archive dated leads; do python3 -B verify.py --track "$mode"; done
python3 -B audit.py
python3 -B crosscheck.py
python3 -B sensitivity.py
python3 -B metrics.py
python3 -B review.py
node verify-browser.cjs
```

수집 재개는 별도 복제본에서 필요한 한 원천씩 수행한다. 공개 사이트의 제한과 변경을 따른다. 일부 수집기는 오류를 기록하고 다음 날짜로 이동하므로 완료 후 날짜별 결손을 확인한다. 덮어쓰기 전에 원천 판본과 `data/frozen.json`을 함께 보존한다. DuckDB는 NewsMood 변환에만 필요하고 브라우저 검사에는 Chrome과 playwright-core가 필요하다.

```sh
python3 -B windows.py
python3 -B warc.py
python3 -B gaps.py
python3 -B revisions.py
python3 -B storyfeed.py
python3 -B fronts.py techmeme
python3 -B fronts.py memeorandum
python3 -B primary.py fed
python3 -B primary.py wire
python3 -B abstracts.py
python3 -B bea.py
../event-replay-audit/.venv/bin/python -B newsmeta.py
python3 -B filings.py "$LOCAL_FILING_ARCHIVE"
python3 -B close_window.py
# audit.py로 미일치 자료를 확인한 뒤에만 쓰는 사후 점검
python3 -B followup.py
```

`filings.py`는 최초 준비 때만 `hub.sqlite3`와 압축 공시 묶음이 든 과거 자료 폴더를 읽는다. 스냅샷에 없는 회사·날짜는 검색할 수 없다. `bea.py`의 연도 선택값은 2026년 12월 기준이고, 다른 해에는 연도와 실제 응답을 재확인해야 한다. 수집 요청의 시점이 다르면 검색 가능한 원문이 달라질 수 있다.
