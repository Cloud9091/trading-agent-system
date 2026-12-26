# 2년 뉴스 복원 현황과 실제 누락 사례

이 문서는 초기 조사 결과다. 후속 수집과 재생 결과는 [730일 뉴스 재생 실측과 제약](replay-lab.ko.md)에서 확인할 수 있다.

2026-12-26 조사 · [설계](replay-architecture.ko.md) · [구현계획](replay-implementation.ko.md) · [수집과 재검사 방법](../../evaluation/event-replay-audit/README.md)

**모든 날짜에 찾아볼 일반 뉴스가 생겼다. 주요 사건과 당시 판본을 모두 확보했다는 근거는 아직 없다.** 2024-12-25~2026-12-24 ET, 730일을 일별로 대조했다. 관측 수는 보관된 행 수다. 기사 중복과 재전재, 같은 사건의 진행·반론이 섞여 있다. 일반 뉴스의 제목과 단서 수, AI에게 공개해도 되는 원문 수, 별개 사건 수를 구별한다. 지금은 첫 번째만 집계했다.

[일별 대장](replay-data/daily.csv) · [월별 대장](replay-data/monthly.csv) · [ET 기준 남은 구간](replay-data/queue.csv) · [UTC 파일 목록](replay-data/manifest_utc.csv). 보도 제목·원문 주소·판본 검사 자료는 개발용 로컬 경로에만 둔다.

## 기존 2년 평가 자료의 한계

- `swing-replay-2y/history.sqlite`와 `calendar.csv`를 일자·종류별로 대조했다. 730일에 걸쳐 있던 세계 사건 13,037행은 사후 편집이 가능한 [Current events](https://en.wikipedia.org/wiki/Portal:Current_events)의 주제명과 링크 중심이었다. 보관된 월별 HTML을 다시 읽어 사건 설명과 외부 링크 16,219개를 복원했다. 이 중 경제·기업 분류는 667행에 불과하다. 사후에 이름 붙은 사건과 결과를 포함해 검색 누락 대조용으로 격리했다.
- 기존 일반 뉴스 246,970행은 2026-05-21~12-24의 218일이다. 초기 512일은 비었다. 선별·중복 제거·24시간 초과 지연 제외를 이미 거친 자료인데도 그중 126,160행이 공개보다 수집이 한 시간 넘게 늦었다. 외부 링크를 직접 넣지 않은 기존 내부 참조가 있어 원문을 추가로 연결해야 한다.
- SEC 125,793행은 482일에 분포한 공시 종류·항목 번호와 문서 경로 중심이다. 마지막 날짜는 2026-12-02다. 상장사 최신 대응표·일부 서식·날짜 단위 처리에는 누락과 시점 문제가 있다. [EDGAR 색인 안내](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data)를 따라 당시 발행사 전체와 원문·첨부·배포 시각을 별도로 복원해야 한다.
- 연준 300행, 일정 998행, NASA 505행, NVIDIA 223행, 대통령 문서 733행에 기관·기간 쏠림이 있다. 금리 499행은 보조 정보이며 가격 변동 7,725행은 사후 평가용이다. 기존 Hacker News 78,328건은 AI라는 검색어를 사용한 게시물 제목이다. 독립적인 전체 산업 뉴스로 계산하지 않았다. 기존 선별 서사 22건은 검사용 사례다.
- [과거 D2 비교](d2-next-results.ko.md)의 101회는 지표와 규칙에 대한 결과다. 별도 9회 모델 시험에서는 후보 27개 중 제품 미상이 24개였고, 그중 두 날짜에만 기사 제목 18개를 보충했다. 이 실험으로 당시 원문을 자유롭게 찾은 AI가 실패했다고 판단할 수 없다.

## 실제 수집과 잔량

| 항목 | 측정 결과 | 어디까지 쓸 수 있나 |
| --- | --- | --- |
| [GDELT GKG](https://blog.gdeltproject.org/gdelt-2-0-our-global-world-in-realtime/) | ET 714일, 1,073,569행 | 기본 15시의 한 구간과 파일이 없을 때의 대체 구간에서 제목·주소를 추출했다. 수집 슬롯을 원 발행시각으로 쓰지 않는다 |
| [Common Crawl CC-NEWS](https://commoncrawl.org/blog/news-dataset-available) | 25개월 파일 목록 점검, 중단 전후 272개 파일 앞 2MiB씩, ET 20일 11,486행 | 온전한 응답에서 제목·주소·WARC 캡처 시각을 가져왔다. 일부 파일만 읽었으며 특정 사건의 완전한 대체 공급원이 아니다 |
| [newsmood 보관 자료](https://huggingface.co/datasets/thorwhalen/newsmood-data) | 실제 ET 409일, 359,948행 | 2025-03-12~2026-05-12 사이 자료로, 배포 설명보다 시작이 늦고 중간 결측도 있다. 특정 주제 검색 기반이며 당시 수신 증명이 없다. 수익·벡터·후대 분류는 사용하지 않았다 |
| 자체 RSS 보관본 | ET 218일, 246,970행 | 해당 제목이 수신된 시점부터 검토 가능하다. 수집 결과가 기사 본문까지 보장하지 않는다 |
| 일반 뉴스 네 경로 합계 | 1,691,973행 중 직접 URL 1,445,003행, 730일에 모두 관측 | 103일은 한 경로, 623일은 두 경로, 4일은 세 경로다. 서로 다른 공급원도 같은 기사를 담을 수 있다. 첫 77일은 특히 취약하다 |
| [연방관보](https://www.federalregister.gov/) 발간 목록 | 25개월 공식 건수 일치. 전체 50,002건, 일반 공고 40,511건, 규칙안 3,329건, 규칙 5,429건, 대통령 문서 733건 | 정식 발간 기준이다. 기존 대통령 문서와 중복해서 더하지 않는다 |
| [사전 공개](https://www.archives.gov/federal-register/public-inspection/about.html) | 평일 522일 응답의 건수 대조, 문서 번호 기준 50,112개. 그중 129개는 접수 시각 없음 | 발간·사전 공개가 모두 범위 안에 있고 사전 공개 날짜가 앞선 문서 49,835개. 사후 편집 문구가 있을 수 있어 원판 확인이 필요하다. 주말 특별 게시를 여기서 완전하다고 보지 않는다 |
| [PR Newswire 월별 목록](https://www.prnewswire.com/sitemap-gz.xml) | 25개월, 기간 안의 수정 시각 기준 원문 위치 429,369행 | 링크 수집용이다. URL 문구를 기사 제목으로, 수정일을 발행일로 쓰지 않는다. 원문·배포 시각 추출이 남았다 |

UTC 날짜 기준 25개월을 모두 조사한 결과 [GDELT 파일 목록](https://data.gdeltproject.org/gdeltv2/masterfilelist.txt)에 GKG 파일이 96개인 날 702일, 일부인 날 11일, 전무한 날 17일이었다. 2025-06-15~07-01 UTC다. 실제 ET 자정 경계로 재계산하면 전무한 날은 6월 15~30일의 16일이다. 7월 1일 ET 밤에는 자료가 있다. 월별 대표 GKG 25개와 CC-NEWS 표본을 직접 열었고, 별도 [GAL](https://blog.gdeltproject.org/announcing-the-gdelt-article-list-rss-feed/) 월별 대표 URL은 25회 모두 실패했다. 이것으로 GAL 전체가 소멸했다고 단정하지 않았다.

ET 기준 70,080개 예상 구간 중 68,398개가 목록에 있었고 1,682개는 없었다. 714개 기본 표본과 아래 두 날짜에 대한 추가 190개를 읽었다. **목록에 있는 67,494개 구간이 아직 남았다.** 총 압축 약 306.5GiB 중 남은 전송량 추산은 약 301.2GiB다. 전체 저장·본문 색인 용량과는 다르다. 날짜 대장의 `gkg_samples`에는 공통 표본만, `queue.csv`의 `case`에는 추가 진단분만 들어간다. 검사용으로 더 읽은 날을 전략 비교에서 유리하게 만들지 않는다.

## 사건이 순차적으로 확인된 실제 사례

### 1. 전력 인프라 선행 단서가 어디서 빠지는가

| 뉴욕 시점 | 당시에 새로 알 수 있는 내용 | 일별 표본과 비교 |
| --- | --- | --- |
| 2025-05-15 08:30 | [나비타스가 AI 전력 기술 행사를 예고](https://www.globenewswire.com/news-release/2025/05/15/3082164/0/en/Navitas-Hosts-AI-Tech-Night-to-Reveal-Next-Generation-Platform-for-Hyperscale-Data-Centers.html)했다. 제품과 행사에 관심을 가질 근거다 | 이날 GKG 96개 구간의 유효 제목 147,936행에서 회사명·링크가 잡힌 3행 중 해당 배포 번호 또는 행사 관련 문구는 0건이었다. 다른 표현의 존재 가능성은 남는다 |
| 05-19 | [Vertiv가 NVIDIA의 800V 전력 구조에 맞춘 계획을 알렸다](https://investors.vertiv.com/news/news-details/2025/Vertiv-Accelerates-AI-Infrastructure-Evolution-in-Alignment-with-NVIDIA-800-VDC-Power-Architecture-Announcement/default.aspx). 어느 전력 부품이 필요할지 조사할 단서다 | newsmood에서 제목 확인. 아직 다른 회사가 고객을 확보했다고 소급할 수 없다 |
| 05-21 16:17 | [나비타스가 NVIDIA와의 설계 협력을 발표](https://www.globenewswire.com/news-release/2025/05/21/3086170/0/en/NVIDIA-Selects-Navitas-to-Collaborate-on-Next-Generation-800-V-HVDC-Architecture.html)했다. 계약 규모나 확정 매출은 추가 근거가 필요하다 | 15시 표본은 놓쳤다. 96개 구간 146,981행에서 관련 규칙에 맞는 5행을 찾았고 첫 일치가 16:45 구간에 있는 배포 원문이다. 실제 발표 시각과 다르다 |
| 05-27 | [후속 8-K](https://ir.navitassemi.com/static-files/eae49e2b-ce72-4095-9b43-9e485edf906a)가 이전 발표를 언급한다 | 기존 자료에는 공시 항목만 있다. 이전 발표의 재인용과 새로 나온 내용을 분리해야 한다 |

이 두 날은 문제를 알고 추가로 수집한 **누락 진단**이다. 회사명이나 관련 용어를 미리 받은 AI의 투자 적중 사례가 아니다. 발표 당일 96구간을 모두 읽는 작업과 배포망·행사·기업 원문을 별도 추적하는 작업이 각각 필요하다.

### 2. 딥시크의 충격과 해소는 같은 시점에 알 수 없다

- [R1 논문 초판](https://arxiv.org/abs/2501.12948v1)은 초판과 후속판을 구분해야 한다. 제출일은 실제 일반 공개 시각과 구별한다. 논문이 다룬 소형 모델 증류와 특정 경쟁사 출력의 무단 이용 의혹도 다른 주장이다.
- 1월 24일 [Aider 시험](https://aider.chat/2025/01/24/r1-sonnet.html)은 혼합 사용 결과다. 단독 대체 능력과 사용자 전반의 경험으로 확대하지 않는다. GKG 같은 시각 표본에서 DeepSeek 제목은 24일 1건, 26일 2건, 27일 45건, 28일 25건이었다. 전재와 표본 구성의 영향을 받아 이 수치로 최초 관심 시점이나 시장 전체의 관심도를 판정하지 않는다.
- 1월 29일 [Azure 배포](https://azure.microsoft.com/en-us/blog/deepseek-r1-is-now-available-on-azure-ai-foundry-and-github/)는 채택 가능성과 기존 클라우드 수요 지속을 함께 조사할 단서다. 비용 경쟁, 실제 사용량, 도입 제한, 고객 투자 계획과 철회를 서로 다른 가설로 추적한다. 특정 의혹이나 주가 반등만으로 위험 해소를 확정하지 않는다.

### 3. 일정, 정책과 실제 수신

- [연준 일정 예고](https://www.federalreserve.gov/newsevents/pressreleases/monetary20240809a.htm), [2025-01-29 14시 성명](https://www.federalreserve.gov/newsevents/pressreleases/monetary20250129a.htm), [02-19 14시 의사록](https://www.federalreserve.gov/newsevents/pressreleases/monetary20250219a.htm)을 구분한다. 별도 메모리 검색 시험에서 실제 성명·의사록 제목과 가정한 5분 수신 지연을 썼다. 발표 전과 수신 전에는 보이지 않고 이후 해당 문서만 검색됐다. 미래 문서·사후 기록·개인 자료를 추가한 후에도 과거 결과가 같았다.
- 4월 2일 [백악관 상호관세 발표](https://www.whitehouse.gov/presidential-actions/2025/04/regulating-imports-with-a-reciprocal-tariff-to-rectify-trade-practices-that-contribute-to-large-and-persistent-annual-united-states-goods-trade-deficits/)가 있었다. 관보 문서 2025-06063의 [사전 공개 기록](https://www.federalregister.gov/api/v1/public-inspection-documents/2025-06063.json)은 4월 4일 11:15 ET, [발간](https://www.federalregister.gov/d/2025-06063)은 4월 7일이다. 세 날짜 중 한 날짜로 합치면 정책 충격과 검증이 뒤섞인다.
- 실제 보관 RSS 1건에서 2026-05-21 05:37 ET 공개와 19:16경 수신을 구별해 그 사이에는 수신 재생 검색에 보이지 않는 것도 검사했다. 이 검사는 최소 사례의 검색 경계를 확인한 것이다. 실시간 조사 모델과 모든 검색 경로가 격리됐다는 검증은 R2~R3에 남아 있다.
