# 시장 뉴스 복원 조사 도구

개발용 원천 점검과 재현 도구다. 운영 전략·브라우저 프로필·API 키를 사용하지 않는다. [조사 결과](../../docs/investing/replay-coverage.ko.md)와 [후속 구현 순서](../../docs/investing/replay-implementation.ko.md)를 함께 읽는다. 평가 DB와 생성 HTML은 비공개 로컬 산출물이다. 웹 게시나 모델 입력을 위한 파일로 쓰지 않는다.

## 이미 수집한 자료로 재현

이 폴더에서 실행한다. Python 3.11 이상, SQLite FTS5, DuckDB가 필요하다. 로컬 시험 환경은 Python 3.14.6과 DuckDB 2.0.1을 사용했다. 아래 첫 경로는 이 개발 복제본 기준의 기존 연구 자료 부모 폴더다. 다른 PC에서는 그 자료가 있는 폴더로 바꾼다.

```sh
BASE=../../../..
.venv/bin/python -B slots.py
.venv/bin/python -B build.py "$BASE"
.venv/bin/python -B coverage.py "$BASE"
.venv/bin/python -B verify.py
.venv/bin/python -B browse.py
node verify-browser.cjs
```

- 비공개 기존 자료는 swing-replay-2y 폴더의 history.sqlite, calendar.csv, news.csv, raw 안의 월별 wiki HTML·fed·nasa JSON과 blind-replay 폴더의 headlines.csv.gz다. 기존 자료는 읽기 전용이다. 기사 원문, 사적 게시글, 인증 정보는 저장소에 올리지 않는다.
- news.parquet는 공개 [newsmood-data](https://huggingface.co/datasets/thorwhalen/newsmood-data)에서 받아 이 폴더에 둔 뉴스 파일이다. 사용한 파일의 SHA-256은 `945629b159eed99b46cd988af179c23e80255b644c0480e851b41afbb5d59507`이다. 파일에서 제목·시각·URL·원천 식별자만 추출한다. 같은 경로의 후속판은 기간과 수가 다를 수 있다.
- inventory.sqlite는 원천별 lead, 사후 대조 전용 retrospective, issue와 inspection, 목록 결손 gaps를 보관한다. source별로 day의 의미가 달라 이 DB를 그대로 시간 검색에 넣으면 안 된다. review.html은 일자별 원천 미리보기다. 미국 동부 날짜를 입력하거나 앞뒤로 넘긴다. 외부 링크는 현재 페이지로 열린다. 로컬 미리보기는 원천의 전체 텍스트를 표시하지 않는다.
- review.html의 일반 뉴스는 분류용 단어와 같은 날 반복된 단어를 사용해 분야별 최대 3건을 고른 사람용 읽기 순서다. 자주 보도된 주제가 과대표집되고 작은 단독 보도나 비영어 자료가 빠질 수 있다. 선택하지 않은 원자료도 lead에 남긴다. 이 순서를 발굴·평가용 후보 필터로 재사용하지 않는다.
- verify.py는 두 날짜의 모든 GKG 구간을 별도 검사하고, 과거 시점만 읽는 소형 검색 시험을 수행한다. verify-browser.cjs는 설치된 playwright-core와 임시 헤드리스 Chrome을 이용한다. 730일 날짜 전환·행 수·화면 폭·링크 형식·외부 네트워크 요청을 검사하고 종료한다. 링크 원문 16,219건이 현재도 살아 있음을 검사하는 도구는 아니다.

## 새 원천 판본을 만드는 방법

재현에 필요한 파일 목록과 묶음은 같은 작업 폴더에 보관한다. 새 판본은 별도 폴더를 사용한다. 네트워크 접근이 필요한 작업이며 외부 기록이 바뀌면 결과도 달라진다. 아래는 첫 조사의 범위다.

```sh
python3 -B archive_probe.py
python3 -B sample.py
python3 -B slots.py --download
python3 -B collect_gkg.py
python3 -B collect_cc.py
python3 -B collect_register.py
python3 -B collect_wire.py
python3 -B check_days.py
python3 -B slots.py
```

기본 수집은 GKG의 뉴욕 15시 구간을 읽고 없으면 11시, 그것도 없으면 가능했던 첫 구간을 택한다. CC-NEWS는 GKG 중단 전후 파일의 앞부분만 읽는다. 관보는 공식 월별 전체 문서 목록과 평일별 사전 공개 목록을 읽는다. 배포망은 월별 URL과 수정일만 저장한다. check_days.py가 나비타스 사례를 추가로 읽은 결과는 case-only에 격리한다. 25개월 원천 표본을 확인한 sample.py의 행은 일별 뉴스 분모에 더하지 않는다.

모든 구간의 수집기를 시험할 때는 **새 작업 폴더**에서 `python3 -B collect_gkg.py --every-slot --start 2025-05-21 --end 2025-05-21`처럼 범위를 정한다. 누락된 파일을 다시 확인하고 실패 상태를 검토한다. 2년 전체는 약 306.5GiB 전송 규모다. 이미 만들어진 원천 검토용 행 DB를 2년 전체에 그대로 확장하지 않는다. 월별로 나눈 보관과 시점별 색인이 필요하다.

## 대장 해석

- daily.csv는 ET 730행, monthly.csv는 달력의 양끝 일부 월을 포함한 25행이다. 같은 날짜의 원천별 관측량이며 사건 수나 당시 읽을 수 있었던 원문 수가 아니다. 한 기사·여러 전재와 여러 시점의 동일 정책을 단순 합산해 사건 수로 읽지 않는다.
- manifest_utc.csv는 파일명 UTC 기준이다. queue.csv에서 expected는 ET의 실제 15분 구간 수, sample은 기본 수집 구간, case는 추가 대조 구간, missing은 목록에 없는 구간, listed는 목록에 있으나 미처리한 구간이다. pending_bytes는 listed의 압축 바이트 합이다.
- no_rss, no_gkg_sample은 원천 결손이며 wide_news_sources는 네 일반 뉴스 공급 경로 수다. wire_modified는 사이트맵 수정 시각 기준 URL 수다. requires_review는 원문·주요 사건의 검토가 끝나지 않은 날이다. 사람이 별도 검토하기 전에는 해제하지 않는다.
