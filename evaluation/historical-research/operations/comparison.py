"""Create a post-run local comparison. Only aggregate metrics go in documentation."""
from variants import V,BASE,schedule
from measure import lines
from collections import Counter
from html import escape
import sqlite3,json,sys
arms={'base':'기존','source':'원문 보강','discovery':'발굴·검증 분리','budget':'예산 배분'}
def folder(a,k):return (BASE if a=='base' else V/a)/k
def read(f):return json.loads(f.read_text())
def group(a,k):
    d=folder(a,k)
    if a!='base':assert (d.parent/'validated').exists()
    s=read(d/'results.json')
    root=d/'runtime/evaluation/g13'
    db=sqlite3.connect((root/'watch.sqlite').as_uri()+'?mode=ro',uri=True)
    counts=Counter()
    events={}
    details=[]
    byday={}
    for p in sorted((root/'runs').glob('*.json')):
        for c in read(p)['value']['cases']:
            key=c['event']['url']
            events[key]=[f['symbol'] for f in c['firms']]
            counts['examined']+=bool(c['rounds'])
            counts['followup']+=len(c['rounds'])>1
            counts['named']+=bool(c['firms'])
            counts['reviewed']+=bool(c['firms'] and c['critic'])
            counts['matched']+=sum(x['proof']['status']=='match' for x in c['claims'])
            counts['finance']+=sum(f['status']=='ok' for f in c['firms'])
            review=c['critic']['answer']['interest'] if c['critic'] else 'pending'
            if c['firms']:counts[review]+=1
            for f in c['firms']:
                details.append(dict(symbol=f['symbol'],role=f['role'],event=c['event']['event'],status=f['status'],review=review,
                                    invalid=c['rounds'][0]['answer']['invalid'],date=c['cut']))
                byday.setdefault(c['cut'][:10],[]).append(f['symbol'])
    if db.execute("SELECT 1 FROM sqlite_master WHERE name='observations'").fetchone():
        counts['obs'],counts['checked']=db.execute("select count(*),count(checked) from observations").fetchone()
    for kind,status,usage in db.execute('select kind,status,usage from calls'):
        u=json.loads(usage or 'null') or {}
        counts[kind+'Tokens']+=u.get('tokens') or 0
        counts['missingUse']+=int(not u.get('tokens'))
    for _,e in lines(d/'allocation.jsonl'):
        counts['targets']+=1
        counts['zeroTarget']+=e['target']==0
    db.close()
    counts.update(market=s['tables']['market_views'],leads=s['opportunities'],search=s['calls'].get('search/ok',0),
      firmCount=len(details),symbols=len(set(x['symbol'] for x in details)),paths=s['tables']['paths'],
      critic=s['runs'].get('critic',0),held=s['tasks'].get('일일 예산 도달',0),exhausted=s['daysOver'],
      news=sum(s['proofs'].values()),quoted=s['proofs'].get('match',0),expert=s['calls'].get('insight/ok',0),
      tokens=s['usage']['tokens'],cached=s['usage']['cached_input_tokens'],audited=s['audit']['replayed'],
      domain=s['proofs'].get('domain',0),blocked=s['issues'],impact=s['missing'].get('news.impact',0),pulses=s['tables']['pulses'],failure=s['states'].get('pulse/수집 장애',0),
      fresh=s['priceFresh'],feed=s['signals'].get('feed',0),risk=s['risk2'])
    return counts,events,details,byday,s
def ratio(x,y):return f'{x}/{y} ({100*x/y:.1f}%)' if y else '—'
def table(headers,rows):
    def cells(tag,row):return ''.join(f'<{tag}>{escape(str(x))}</{tag}>' for x in row)
    return '<div class="box"><table><thead><tr>'+cells('th',headers)+'</tr></thead><tbody>'+''.join('<tr>'+cells('td',r)+'</tr>' for r in rows)+'</tbody></table></div>'
def render():
    results={a:{k:group(a,k) for k in 'AB'} for a in arms}
    paired=read(V/'source/paired.json')
    supply=read(V/'coverage.json')
    raw={}
    html=['''<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>투자 기회 발굴 실험 결과</title><style>
    body{background:#f4f6fa;color:#172943;font:16px/1.65 system-ui;margin:0 auto;padding:4vw;max-width:1150px}
    h1,h2{letter-spacing:-.04em;line-height:1.35}h2{margin-top:2em}small{color:#077971;font-weight:700}
    .box{overflow:auto;background:white;border:1px solid #d1d9e6;border-radius:12px;margin:14px 0}
    table{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}th,td{padding:12px;text-align:left;white-space:nowrap;border-bottom:1px solid #e3ebf4}
    th{color:white;background:#12304f}td:first-child{font-weight:650}tr:nth-child(even){background:#f7fafc}
    summary{color:#096f69;cursor:pointer;font-weight:650;padding:8px 0}details{margin-top:12px}
    article{padding:14px 22px;border-radius:12px;background:white;margin:12px 0}b{color:#066762}p{max-width:80ch}</style>
    <small>G1.3　/　동일 구간 재생　/　비공개</small><h1>산업 아이디어가 기업 발굴로 이어졌나?</h1>
    <p>A는 2025년 1월 22일~2월 4일, B는 2026년 7월 15일~28일이다. 각 조건에서 두 구간을 독립적으로 운영했다. 종목·사건을 지정하지 않았다. 아래의 기업명은 과거 시점의 미검증 조사 단서다.</p>''']
    for key in ['AB','A','B']:
        rows=[];quality=[];audit=[]
        raw[key]={}
        for a,label in arms.items():
            data=results[a]
            c=Counter()
            for k in key:c.update(data[k][0])
            allnames={d['symbol'] for k in key for d in data[k][2]}
            c['symbols']=len(allnames)
            shared=[(k,url) for k in key for url in data[k][1] if url in results['base'][k][1]]
            c['sameEvent']=len(shared)
            c['sameEventNamed']=sum(bool(data[k][1][u]) for k,u in shared)
            raw[key][a]=dict(c)
            rows.append([label,c['market'],c['leads'],c['examined'],c['held'],c['named'],c['symbols'],c['reviewed'],c['paths']])
            quality.append([label,ratio(c['quoted'],c['news']),c['matched'],c['followup'],c['critic'],c['finance'],c['expert'],f"{c['tokens']:,}",f"{c['cached']:,}"])
            audit.append([label,c['audited'],c['pulses'],c['failure'],c['fresh'],c['feed'],c['risk'],c['domain'],c['blocked'],c['missingUse']])
        html+=['<h2>'+{'AB':'두 구간 합계','A':'A · 충격일 포함','B':'B · 정례 발표가 적은 구간'}[key]+'</h2>',
          table('조건 장전 기회제시 심층조사 예산보류 기업제시 고유기업 기업반론 추적등록'.split(),rows),
          table('조건 장전인용일치 심층인용일치 후속검색 반론전체 재무확인 전문가호출 총토큰 캐시포함분'.split(),quality)]
        if key=='AB':html.append('<p>심층조사와 기업제시는 각각 검색 응답을 받은 사건 수와 그중 기업을 남긴 사건 수다. 기업반론은 기업을 제시하고 반론까지 받은 사건 수다. 추적 등록에는 반론이 부정적인 경우도 포함될 수 있다. 인용 일치는 문구 대조 결과다. 수혜나 수익성을 입증하지 않는다.</p>')
        html.append('<details><summary>실행과 입력 누락</summary>'+table('조건 검색재대조 감시실행 수집장애 시세최신 기사신호 위험2 출처제외 미리보기차단 사용량누락'.split(),audit)+'</details>')
        if key=='AB':continue
        html.append('<details><summary>날짜별 장전·심층 조사와 사용량</summary>')
        for day in schedule(key)['sessions']:
            dayrows=[]
            for a,label in arms.items():
                _,_,_,syms,s=results[a][key]
                v=s['days'].get(day,{})
                dayrows.append([label,v.get('lead') or '—',' / '.join(str(t[2] or t[1]) for t in v.get('tasks',[])),', '.join(syms.get(day,[])) or '—',f"{v.get('tokens',0):,}"])
            html+=['<h3>'+day+'</h3>',table(['조건','장전 조사 방향','실행','기업 단서','토큰'],dayrows)]
        html.append('</details>')
    c=raw['AB']
    baseline,discovery,budget,source=[c[k] for k in ('base','discovery','budget','source')]
    opened=sum(r['distinctAddedRead'] for r in supply.values())
    html.insert(1,f'''<article><b>발굴과 검증을 분리한 결과</b>
    <p>기업 단서가 기존 {baseline['symbols']}곳에서 {discovery['symbols']}곳으로 바뀌었다. 심층 조사 {discovery['examined']}건 중 {discovery['named']}건에서 기업을 제시했다. 정식 추적은 {discovery['paths']}건이다.</p>
    <p>기존과 시작 URL이 같은 사건 {discovery['sameEvent']}건 중 {discovery['sameEventNamed']}건에서도 기업을 제시했다. 서로 다른 날짜에 뽑은 같은 URL도 포함한다.</p>
    <b>근거와 예산</b><p>추가한 자료 중 {opened}개를 직접 열었다. 장전 인용 일치는 기존 {ratio(baseline['quoted'],baseline['news'])}, 보강판 {ratio(source['quoted'],source['news'])}였다. 예산 배분판의 일일 한도 보류는 {budget['held']}건으로 기존 {baseline['held']}건과 차이가 났다. 예산 배분은 지시문에 목표를 제시하는 방식이다.</p></article>''')
    html.append('<h2>같은 인용문으로 원문 공급만 바꿔 본 결과</h2>')
    html.append(table('구간 인용선정 건수 기존일치 보강일치 개선 악화 재현차이'.split(),[[k,arms['source' if name=='new' else 'base'],s['total'],s['original'],s['added'],s['gained'],s['lost'],s['sameInputMismatch']] for k,p in paired.items() for name,s in p.items()]))
    html.append('<h2>실제로 남긴 기업 가설</h2>')
    for a,label in arms.items():
        for k in 'AB':
            for d in sorted(results[a][k][2],key=lambda row:row['date']):
                html.append('<article><small>'+escape(label+' · '+k+' · '+d['date'])+'</small><h3>'+escape(d['symbol'])+'</h3><p>'+escape(d['event'])+'</p><p><b>수혜 가설</b>　'+escape(d['role'])+'</p><p><b>기각 조건</b>　'+escape(d['invalid'])+'</p><p>재무 '+escape(d['status'])+'　반론 '+escape(d['review'])+'</p></article>')
    html.append('<h2>해석의 한계</h2><p>각 조건은 한 번씩 실행했다. 모델의 판단과 선택 사건이 달라질 수 있다. 과거 중요도 피드와 장중 가격, 일부 공시 원문이 부족하다. 모든 감시 슬롯이 실행돼도 일부 자료는 수집 장애로 기록된다. 전문가 게시글 표본은 B에만 3건이다. 매매성과·전문가 대체·충격 탈출 능력은 이 시험으로 판정할 수 없다.</p></html>')
    (V/'counts.json').write_text(json.dumps(raw,indent=2))
    (V/'comparison.html').write_text('\n'.join(html))
if __name__=='__main__':render()
