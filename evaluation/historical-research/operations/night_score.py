"""Offline checks and scoring on closed, per-window ledgers only."""
from night import N,CAP,verify,read,save,HERE,digest
from audit_search import check
from measure import measure
from lab_score import Tape,PERIODS
from bisect import bisect_right
from collections import Counter
from statistics import median
import sqlite3,sys,subprocess,json,datetime as dt
from html import escape
def outcomes(rows,tape):
    seen=set()
    for row in rows:
        symbol=row['symbol']
        if symbol in seen:continue
        seen.add(symbol)
        at=dt.datetime.fromisoformat(row['created']).timestamp()
        i=bisect_right(tape.closes,at)-1
        entry=bisect_right(tape.bells,at)
        row['returns']={str(n):tape.grade(i,entry,n,symbol) for n in PERIODS}
def audit(k):
    p=N/k
    assert (p/'done').is_file()
    verify(k)
    check(k,workspace=N)
    s=measure(k,True,workspace=N,cap=CAP)
    subprocess.run(['node','--no-warnings','--experimental-strip-types','compare.mjs','overnight',k],cwd=HERE,check=True)
    db=sqlite3.connect((p/'runtime/evaluation/g13/watch.sqlite').as_uri()+'?mode=ro',uri=True)
    db.row_factory=sqlite3.Row
    cases=[]
    if db.execute("select 1 from sqlite_master where name='observations'").fetchone():
        for row in db.execute("select * from observations order by created,rowid"):
            a=json.loads(row['proposal'])
            check_result=json.loads(row['result'] or '{}')
            cases.append(dict(symbol=row['symbol'],created=row['created'],event=a['event']['event'],role=a['role'],
                invalid=a['invalid'],rotation=a['rotation'],growth=a['growth'],review=check_result.get('review','pending'),
                finance=check_result.get('finance','pending'),next=check_result.get('next'),checked=row['checked']))
    public=p/'runtime/evaluation/g13/runs'
    counters=Counter()
    for f in public.glob('*.json'):
        for case in read(f)['value']['cases']:
            counters['named']+=bool(case['firms'])
            counters['matched']+=sum(c['proof']['status']=='match' for c in case['claims'])
            counters['follow']+=len(case['rounds'])>1
            if case['critic']:counters[case['critic']['answer']['interest']]+=1
    peak=db.execute("select max(total) from (select sum(json_extract(usage,'$.tokens')) total from calls group by day)").fetchone()[0]
    db.close()
    if cases:outcomes(cases,Tape())
    verified=dict(protocol=digest(N/'protocol.json'),n=k,candidates=cases,counters=counters,peak=peak,
        result=digest(p/'results.json'),audit=digest(p/'audit.jsonl'))
    save(p/'score.json',verified)
    # Only a derived search index is disposable. Retain original material, answers and receipts.
    (p/'prefix.db').unlink(missing_ok=True)
def summarize(letters):
    c=Counter()
    performance={str(n):[] for n in PERIODS}
    records=[]
    for k in letters:
        folder=N/k
        verified=read(folder/'score.json')
        assert verified['result']==digest(folder/'results.json') and verified['protocol']==digest(N/'protocol.json')
        s=read(folder/'results.json')
        cs=verified['candidates']
        row=Counter(dict(windows=1,market=s['tables']['market_views'],opportunities=s['opportunities'],
            cases=s['runs'].get('cases',0),critic=s['runs'].get('critic',0),unique=len(set(x['symbol'] for x in cs)),
            finance=sum(x['finance']=='ok' for x in cs),paths=s['tables']['paths'],revisions=s['tables']['revisions'],
            holds=s['tasks'].get('일일 예산 도달',0),unsettled=s['tasks'].get('사용량 미확인',0),
            posts=s['tables']['expert_posts'],insights=s['calls'].get('insight/ok',0),quotes=s['proofs'].get('match',0),
            news=sum(s['proofs'].values()),risk=s['risk2'],tokens=s['usage']['tokens'],cached=s['usage']['cached_input_tokens'],
            slots=s['expected'],absent=s['absent'],extra=s['extra'],searches=s['audit']['replayed'],different=s['audit']['different'],
            pulses=s['tables']['pulses'],feedIssues=s['states'].get('pulse/수집 장애',0),failed=s['states'].get('research/실패',0)))
        row.update(verified['counters'])
        c.update(row)
        records.append(dict(k=k,totals=row,days=list(s['days']),candidates=cs))
        for x in cs:
            for horizon,r in x.get('returns',{}).items():performance[horizon].append(r)
    perf={}
    for n,rs in performance.items():
        ok=[r for r in rs if r['status']=='ok']
        perf[n]=dict(status=Counter(r['status'] for r in rs),eligible=len(ok),hits=sum(r['hit'] for r in ok),
            excess=median([r['excess'] for r in ok]) if ok else None,positive=sum(r['excess']>0 for r in ok))
    return dict(totals=c,performance=perf,windows=records)
def report():
    html=['''<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>야간 발굴 검증</title><style>body{font:16px/1.7 system-ui;max-width:1200px;margin:auto;padding:3vw;background:#f2f5f9;color:#17304b}
    h1{line-height:1.25}section{background:white;border-radius:14px;padding:18px;margin:16px 0;overflow:auto}
    table{border-collapse:collapse;white-space:nowrap;width:100%;font-size:14px}td,th{padding:9px;border-bottom:1px solid #dae4ee;text-align:left}th{background:#17304b;color:white}
    summary,strong{color:#076c68;cursor:pointer;font-weight:bold}article{border-left:3px solid #148174;padding-left:14px;margin-bottom:18px}</style>
    <h1>기업 발굴과 검증 결과</h1><p>개발용 비공개 보고서 · 구간별로 검증을 마친 결과만 표시한다. 같은 종목의 반복은 구간 안에서 첫 제안 한 번만 평가한다. 정식 추적에는 반론이 부정적인 경우도 포함된다.</p>''']
    def table(head,rows):
        def tr(row,t):return '<tr>'+''.join(f'<{t}>{escape(str(x))}</{t}>' for x in row)+'</tr>'
        return '<table>'+tr(head.split(),'th')+''.join(tr(r,'td') for r in rows)+'</table>'
    for phase,keys in [(2,'ABCDEFGH'),(3,'IJKL')]:
        ready=[k for k in keys if (N/k/'score.json').exists()]
        if not ready:continue
        agg=summarize(ready)
        if len(ready)==len(keys):save(N/f'phase{phase}.json',agg)
        t=Counter(agg['totals'])
        html.append(f'''<section><h2>{phase}차 · {len(ready)}/{len(keys)}구간 검증 완료</h2>
        <p>시장 브리핑 {t['market']}회 · 기업을 제시한 사건 {t['named']}/{t['cases']}건 · 기업 {t['unique']}곳(구간별 합계) · 예산 보류 {t['holds']}회 · 조사 실패 {t['failed']}회</p>
        <p>독립 반론 {t['critic']}회 중 관찰 {t['watch']}, 보류 {t['wait']}, 기각 {t['reject']} · 심층 원문 인용 일치 {t['matched']}건 · 추적 등록 {t['paths']}건</p>''')
        html.append(table('구간 장전 조사 기업제시 기업수 재무확인 반론 추적 예산보류 전문가호출 토큰',
            [[row['k']]+[f'{row["totals"][key]:,}' for key in 'market cases named unique finance critic paths holds insights tokens'.split()] for row in agg['windows']]))
        html.append('<h3>발굴 후 성과</h3>'+table('거래일 평가가능 기간미도래 자료부족·대상외 SPY초과 초과수익률중앙값 선제발굴충족',
            [[n,p['eligible'],p['status'].get('pending',0),sum(p['status'].get(s,0) for s in ('ineligible','missing')),p['positive'],
            f"{p['excess']*100:+.2f}%p" if p['excess']!=None else '—',p['hits']] for n,p in agg['performance'].items()]))
        html.append(f'''<p>총 {t['tokens']:,}토큰 중 캐시 {t['cached']:,} · 검색 응답 재현 {t['searches']:,}건 · 불일치 {t['different']}건 · 예정 누락 {t['absent']}회 · 추가 일정 {t['extra']}회</p>
        <p>중요 뉴스 공급 장애를 포함한 수집 장애 {t['feedIssues']}/{t['pulses']}회 · 장중 위험 대응과 탈출 성능은 판정하지 않는다.</p>''')
        for row in agg['windows']:
            html.append('<details><summary>'+row['k']+' · 기업별 가설과 검증 상태</summary>')
            for x in row['candidates']:
                html.append('<article><strong>'+escape(x['symbol']+'　'+x['created'][:10])+'</strong><br>'+escape(x['event'])+'<br>'+escape(x['role'])+'<br>기각 조건　'+escape(x['invalid'])+'<br>반론　'+escape(x['review'])+'　재무　'+escape(x['finance'])+'<br>다음 확인　'+escape(str(x['next'] or '미정'))+'</article>')
            html.append('</details>')
        html.append('</section>')
    html.append('<p>시점 이후 첫 시가부터 각 기간 종가까지 SPY와 비교했다. 기존 채점기에서 직전 21거래일 상위 20% 밖이던 종목이 이후 상위 20%에 들고, 양의 수익과 SPY 초과, 거래대금 증가율 기준을 함께 채운 경우만 선제 발굴로 집계한다. 당시 비교 종목군에 없거나 관측이 부족한 기업은 별도로 표시한다. 매매비용이나 투자 비중은 적용하지 않았다.</p></html>')
    tmp=N/'report.tmp'
    tmp.write_text('\n'.join(html))
    tmp.replace(N/'report.html')
if __name__=='__main__':
    if len(sys.argv)>1:audit(sys.argv[1])
    report()
