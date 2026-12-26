"""Decisions are sealed before reading outcomes. Uses the original 501 session market tape."""
import json,csv,sys,os,random,statistics as st,collections
from pathlib import Path
work=Path(__file__).resolve().parent
os.umask(0o077)
def load(k):return json.loads((work/(k+'.json')).read_text())
pred={r['day']:r for r in load('predictions')}
pairs={r['day']:r for r in load('pairs')}
sim=work.parents[4]/'regime-replay'
sys.path.insert(0,str(sim))
os.chdir(sim)
from common import ranks,meta,orig
from score import paths
days,op,cl,vol=paths()
assert len(days)==501 and len(pred)==101
# Reconstruct index levels including the warm-up. The future sample is never sent to discovery.
levels={};series=[];dates=[]
for d,p,_,_,_ in orig():
    if not p['spy']:continue
    row={'M':levels.get('M',1)*p['spy']}
    for x,_,_,_,_,r,_ in p['rows']:row[x]=levels.get(x,1)*r
    levels.update(row);series.append(row);dates.append(d)
def sector(day,w,p):
    groups={k:[] for k in p['eligible']}
    for x,o in w['companies'].items():
        if o['sub'] in groups:groups[o['sub']].append(x)
    i=dates.index(day)
    if i+6>=len(series) or len(groups)<10:return {}
    seq=[]
    for j in range(i,i+7):
        def ret(x):return series[j][x]/series[j-20][x]-1
        try:vals={k:st.fmean(ret(x)for x in v) for k,v in groups.items()}
        except KeyError:return {}
        seq.append({k for k,r in ranks(vals).items()if r<=len(vals)//5 and vals[k]>ret('M')})
    def status(k):
        if k in seq[0]:return 'existing'
        for t in range(1,6):
            if k in seq[t]:return 'confirmed' if k in seq[t+1] else 'temporary'
        return 'miss'
    return {key:[status(k) for k in picks] for key,picks in p['fields'].items()}
rows=[];fields=[];audit=0
reference={(r['day'],r['arm']):int(r['success']) for r in csv.DictReader((work.parent/'ab/weeks.csv').open()) if r['mode']=='routes' and r['n']=='21'}
for raw in open('orders.jsonl'):
    z=json.loads(raw);day=z['day'];w=z['week']
    if not w:continue
    p=pred[day];i=days.index(day);co=w['companies']
    bull=z['market'] in ('bull','heat')
    outcomes=sector(day,w,p)
    if outcomes:fields.append(dict(day=day,bull=bull,**outcomes))
    prior=ranks({x:y['r21']for x,y in co.items()})
    for n in [5,21,63]:
        j=i+n
        if j>=len(days):continue
        fwd={k:cl[j][k]/op[i+1][k]-1 for k in co if k in op[i+1] and k in cl[j]}
        bench=cl[j]['M']/op[i+1]['M']-1
        rank=ranks(fwd);total=collections.Counter()
        for v in vol[i+1:j+1]:total.update(v)
        rel={k:total[k]/n/max(co[k]['v20'],1) for k in fwd}
        med=st.median(rel.values())
        for key,picks in {**p['arms'],**pairs.get(day,{}).get('arms',{})}.items():
            ok=[x for x in picks if x in fwd and all(x in cl[t] and x in op[t] for t in range(i+1,j+1))]
            winners=[x for x in ok if prior[x]>.2*len(co) and rank[x]<=.2*len(fwd) and fwd[x]>max(bench,0) and rel[x]>=med*1.25]
            success=bool(winners)
            if n==21 and key in ['A3','A7']:
                assert success==reference[day,'theme-follower'+key[-1]]
                audit+=1
            rows.append(dict(day=day,bull=bull,n=n,arm=key,hit=success,size=len(picks),missing=len(picks)-len(ok),wins=len(winners),first=bool(picks and picks[0] in winners),low=min([cl[t][k]/op[i+1][k]-1 for k in ok for t in range(i+1,j+1)] or [0]),excess=[fwd[k]-bench for k in ok]))
summary={}
for n in [5,21,63]:
    sample=[r for r in rows if r['bull'] and r['n']==n]
    for key in sorted(set(r['arm'] for r in sample)):
        xs=[r for r in sample if r['arm']==key]
        values=[z for r in xs for z in r['excess']]
        summary.setdefault(key,{})[n]=[len(xs),sum(r['hit'] for r in xs),sum(r['size']for r in xs),sum(r['wins'] for r in xs),sum(r['first']for r in xs),sum(not r['size'] for r in xs),sum(r['missing'] for r in xs),round(st.fmean(values)*100,2) if values else None]
def diff(one,two):
    a={r['day']:r['hit']for r in rows if r['arm']==one and r['bull'] and r['n']==21}
    v=[int(r['hit'])-int(a[r['day']]) for r in rows if r['arm']==two and r['bull'] and r['n']==21 and r['day'] in a]
    if not v:return None
    rng=random.Random(183)
    draws=[]
    for _ in range(2000):
        sample=[]
        while len(sample)<len(v):
            i=rng.randrange(len(v));sample.extend(v[(i+j)%len(v)]for j in range(5))
        draws.append(round(100*st.fmean(sample[:len(v)]),1))
    draws.sort()
    return [v.count(1),v.count(-1),draws[50],draws[1949]]
stats={k:[sum(x['bull']for x in fields),sum(x['bull'] and 'confirmed' in x[k] for x in fields),dict(collections.Counter(v for x in fields if x['bull'] for v in x[k]))] for k in ['strength','flow']}
res=dict(summary=summary,field=stats,diff={key:diff('A3',key)for key in ['B3','C3','D3','E3']},paired=diff('D2','next'),audit=audit)
(work/'results.json').write_text(json.dumps(res,indent=2))
(work/'outcomes.json').write_text(json.dumps(dict(rows=rows,fields=fields)))
print('21 days: weeks,hits,picks,winners,first,empty,missing,excess')
for key,nums in summary.items():print(key,nums.get(21))
print(stats,res['diff'],res['paired'],audit)
