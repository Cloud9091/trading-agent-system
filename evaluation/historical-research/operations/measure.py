"""Post-run only. Use actual ledger rows, including non-execution. No trading decisions."""
from sample import HERE,schedule
from stage import ET
import datetime as dt,csv,json,sqlite3,sys,re
from collections import Counter

def lines(file):
    if file.exists():
        with file.open() as f:
            for line in f:
                if line.endswith('\n'):yield json.loads(line)
def ny(s):return dt.datetime.fromisoformat(s).astimezone(ET)
def matching(x):return bool(re.search('deep[ -]?seek|딥[ -]?시크',json.dumps(x,ensure_ascii=False),re.I))
def measure(k,final=False,*,workspace=None,cap=160000):
    folder=(workspace or (HERE/'data'))/k
    root=folder/'runtime/evaluation/g13'
    db=sqlite3.connect((root/'watch.sqlite').as_uri()+'?mode=ro',uri=True)
    db.row_factory=sqlite3.Row
    db.execute("begin")
    query=db.execute
    cfg=schedule(k)
    status={}
    calendar=HERE.parents[2]/'docs/investing/replay-data/operations-calendar.csv'
    expected=set()
    with calendar.open() as f:
        for r in csv.DictReader(f):
            d=r['day_et']
            if d not in cfg['mid']:continue
            times=set(range(0,1440,240))
            if int(r['trading']):
                times.update(range(480,841 if int(r['early']) else 1021,15))
                for col in ['market_et','deep_et']:
                    expected.add(('research',int(ny(r[col]).timestamp())))
            for m in times:
                expected.add(('pulse',int(dt.datetime.fromisoformat(d).replace(tzinfo=ET,hour=m//60,minute=m%60).timestamp())))
    ops=list(query('select * from operations order by due'))
    actual={(x['lane'],int(ny(x['due']).timestamp())) for x in ops}
    status.update(expected=len(expected),absent=len(expected-actual),extra=len(actual-expected))
    ticks=Counter()
    with (folder/'ticks.csv').open() as f:
        for l,t,v in sorted(csv.reader(f)):
            assert int(t)==min(cfg['mid'].values())+60000*ticks[l]
            ticks[l]+=1
            if v=='busy':ticks[l+'_busy']+=1
    status['ticks']=ticks
    status['states']=Counter(x['lane']+'/'+x['state'] for x in ops)
    research=[(x['due'],x['kind'],x['state'],json.loads(x['details'] or '{}')) for x in ops if x['lane']=='research']
    status['kinds']=Counter(x['kind'] for x in ops)
    status['priceFresh']=sum(bool(json.loads(x['details'] or '{}').get('priceFresh')) for x in ops if x['lane']=='pulse')
    status['tasks']=Counter(detail.get('type',detail.get('reason',state)) for _,_,state,detail in research)
    calls=list(query('select * from calls order by started'))
    status['calls']=Counter(c['kind']+'/'+c['status'] for c in calls)
    status['usage']=Counter()
    for c in calls:
        usage=json.loads(c['usage'] or '{}') or {}
        for n in ('input_tokens','output_tokens','cached_input_tokens','tokens'):
            status['usage'][n]+=usage.get(n,usage.get(n.removesuffix('_tokens'),0)) or 0
    status['daysOver']=sum(1 for _ in query("select day from calls group by day having sum(json_extract(usage,'$.tokens'))>=?",(cap,)))
    status['tables']={n:query('select count(*) from '+n).fetchone()[0] for n in
        'pulses market_views signals market_actions paths revisions jobs expert_posts expert_rounds expert_cases'.split()}
    status['experts']=dict(query('select kind,count(*) from expert_rounds group by kind'))
    status['privateArms']={}
    for name,n,with_symbol in query("select json_extract(body,'$.kind'),count(*),sum(json_array_length(body,'$.symbols')>0) from expert_cases group by 1"):
        symbols=query("select count(distinct j.value) from expert_cases,json_each(expert_cases.body,'$.symbols') j where json_extract(body,'$.kind')=?",(name,)).fetchone()[0]
        status['privateArms'][name]=[n,with_symbol,symbols]
    status['signals']=dict(query("select json_extract(body,'$.source'),count(*) from signals group by 1"))
    status['risk2']=query('select count(*) from signals where risk=2').fetchone()[0]
    status['latePrivate']=query('select count(*) from expert_posts where received>observed or published>observed').fetchone()[0]
    status['sources']=Counter()
    status['missing']=Counter()
    status['lateRead']=0
    for x in lines(folder/'reads.jsonl'):
        if x['count']==None:status['missing'][x['service']]+=1
        else:status['sources'][x['service']]+=x['count']
        if x['last']!=None and x['last']>x['now']:status['lateRead']+=1
    status['tools']=Counter(x[2] for x in lines(folder/'calls.jsonl'))
    status['audit']=Counter()
    for _,tool,equal,hits,texts in lines(folder/'audit.jsonl'):
        status['audit']['replayed']+=1
        status['audit']['different']+=int(not equal)
        status['audit']['empty']+=int(hits==0)
        status['audit']['readText']+=texts
    views={}
    previous=None
    proofs=Counter()
    status['deepseek']={}
    def mark(label,t,item):
        if k=='A' and matching(item):status['deepseek'].setdefault(label,ny(t).isoformat())
    for row in query('select * from market_views order by cutoff'):
        item=json.loads(row['body'])
        assert row['previous']==previous==item['prior']
        previous=row['id']
        assert item['cut']<=item['recorded']
        assert item['receipt']['searches']>0 and 'archive_mcp' in item['receipt']['tools']
        for n in item['news']:
            proofs[n['proof']['status']]+=1
            if n['time']:assert ny(n['time'])<=ny(item['cut'])
            mark('news',item['recorded'],n)
        opp=item['opportunity']
        mark('brief',item['recorded'],[item['thesis'],item['concern'],opp,item['news']])
        views[row['day']]=dict(lead=opp and opp['lead'],titles=[n['headline'] for n in item['news']],
           interest=[n['symbols'] for n in item['news'] if n['route']=='discovery'],
           n=len(item['news']),match=sum(n['proof']['status']=='match' for n in item['news']),
           calls=item['receipt']['searches'],at=item['recorded'])
    status['relatedSymbols']=len(set(z for v in views.values() for group in v['interest'] for z in group))
    status['proofs']=proofs
    status['opportunities']=sum(bool(v['lead']) for v in views.values())
    status['linked']=max(0,len(views)-1)
    status['actions']=dict(query('select kind,count(*) from market_actions group by kind'))
    status['feedProblems']=Counter()
    for row in query('select body from pulses order by cut'):
        p=json.loads(row[0])
        status['feedProblems'].update(p['gaps'])
        if k=='A':
            for name in ('risks','leads','recent'):
                mark(name,p['cut'],p[name])
    status['riskTransitions']=query("select count(*) from expert_state where key like 'risk/%' and json_extract(value,'$.shock') is not null").fetchone()[0]
    status['runs']=Counter()
    status['researchGaps']=Counter()
    for path in sorted((root/'runs').glob('*.json')):
        for case in json.loads(path.read_text())['value']['cases']:
            status['runs']['cases']+=1
            for item in ['rounds','firms','claims']:status['runs'][item]+=len(case[item])
            status['runs']['rawFirms']+=sum(len(r['answer']['firms']) for r in case['rounds'])
            status['runs']['critic']+=int(bool(case['critic']))
            status['researchGaps'].update(case['gaps'])
    status['deepQueries']=sum(matching(args) for _,_,_,args,_ in lines(folder/'calls.jsonl')) if k=='A' else None
    status['preview']=sum(x[1][0]=='Pages' for x in lines(folder/'operations.jsonl'))
    status['issues']=sum(1 for _ in lines(folder/'issues.jsonl'))
    status['children']=Counter(x['file']+'/'+str(x['status']) for _,x in lines(folder/'children.jsonl'))
    status['days']={}
    for day in cfg['sessions']:
        if day not in views and not any(t.startswith(day) for t,*_ in research):continue
        tasks=[(kind,state,d.get('reason',d.get('type',d.get('error')))) for t,kind,state,d in research if t.startswith(day)]
        u=sum((json.loads(c['usage'] or '{}') or {}).get('tokens',0) or 0 for c in calls if c['day']==day)
        status['days'][day]={**views.get(day,{}),'tasks':tasks,'tokens':u}
    db.close()
    if final:
        minutes=(cfg['end']-min(cfg['mid'].values()))//60000
        assert ticks['pulse']==ticks['research']==minutes
        assert not expected-actual
        assert status['audit']['replayed']==sum(status['tools'].values())
        assert not status['audit']['different'] and not status['lateRead'] and not status['latePrivate']
        (folder/'results.json').write_text(json.dumps(status,ensure_ascii=False,indent=2))
    return status
if __name__=='__main__':
    for key in ['A','B']:
        s=measure(key,'--final' in sys.argv)
        if '--brief' in sys.argv:
            print(key,s['states'],s['calls'],s['usage']['tokens'],s['audit'],s['tables']['paths'])
        else:print(json.dumps(s,indent=2,ensure_ascii=False))
