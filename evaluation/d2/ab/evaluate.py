"""Offline. Decisions from select.mjs are consumed unchanged. Run with python3 -B."""
import os,sys,csv,json,statistics as st,random,math
from pathlib import Path
from collections import Counter,defaultdict
work=Path(__file__).resolve().parent
sim=work.parents[4]/'regime-replay'
os.chdir(sim);sys.path.insert(0,str(sim))
from common import meta,ranks,period
from score import paths
def load(k):return json.loads((work/(k+'.json')).read_text())
def save(k,rr):
 with (work/(k+'.csv')).open('w',newline='')as f:
  w=csv.DictWriter(f,fieldnames=list(rr[0]));w.writeheader();w.writerows(rr)
def avg(q):
 a=[v for v in q if v is not None];return st.fmean(a)if a else None
data={k:{z['day']:z for z in load(k)} for k in ('full','pairs','routes','rss')}
dates,o,c,vol=paths();cov=meta()
assert len(dates)==501 and len(data['full'])==101
samples={s['day']:s for s in load('sample')}
existing={(r['day'],r['symbol']):r for r in csv.DictReader(open('candidates.csv'))if r['policy']=='previous'}
detail=[];weeks=[];checks=0;seen=defaultdict(set)
for line in open('orders.jsonl'):
 z=json.loads(line);w=z['week'];d=z['day']
 if not w:continue
 i=dates.index(d);a=i+1;obs=w['companies'];prior=ranks({x:k['r21']for x,k in obs.items()})
 for n in [5,21,63]:
  b=i+n
  if b>=len(dates):continue
  perf={x:c[b][x]/o[a][x]-1 for x in obs if x in o[a]and x in c[b]}
  bench=c[b]['M']/o[a]['M']-1
  act=Counter()
  for m in vol[a:b+1]:act.update(m)
  rel={x:act[x]/n/max(1,obs[x]['v20'])for x in perf};center=st.median(rel.values())
  fwd=ranks(perf)
  def calc(x):
   rec=dict(symbol=cov[x]['symbol'],kind=cov[x]['class'],prior=obs[x]['r21'],fresh=int(prior[x]>.2*len(obs)))
   path=[c[j][x]/o[a][x]-1 for j in range(a,b+1)if x in c[j] and x in o[a]]
   ok=x in perf and len(path)==n
   win=ok and fwd[x]<=.2*len(perf) and perf[x]>max(0,bench) and rel[x]>=1.25*center
   return dict(**rec,complete=int(ok),hit=int(win),freshwin=int(win and rec['fresh']),net=perf[x]if ok else None,beat=perf[x]-bench if ok else None,trade=rel[x]/center if ok else None,high=max(path)if ok else None,low=min(path)if ok else None,run=int(ok and max(path)>=.1),freshRun=int(ok and rec['fresh']and max(path)>=.1),roundtrip=int(ok and max(path)>=.1 and path[-1]<=0))
  if n==21:
   for x in w['stocks']['previous']:
    r=calc(x);ref=existing[d,r['symbol']]
    assert r['complete'] and r['freshwin']==int(ref['freshwin'])and abs(r['net']-float(ref['net']))<1e-9
    checks+=1
  for mode,table in data.items():
   if d not in table:continue
   assert z['market']==table[d]['market']
   arms=table[d]['arms'].copy()
   if mode=='pairs':arms['pool']=list(samples[d]['aliases'].values())
   for k,ids in arms.items():
    head=dict(mode=mode,day=d,market=z['market'],bull=int(z['market']in('bull','heat')),year=period(d),n=n,arm=k,fill=dates[a],until=dates[b])
    assert len(set(ids))==len(ids)
    chosen=[]
    for pos,x in enumerate(ids):
     s=seen[mode,k,n]
     row=dict(**head,rank=pos+1,first=int(x not in s),**calc(x))
     s.add(x);detail.append(row);chosen.append(row)
    weeks.append(dict(**head,selected=len(ids),success=int(any(r['freshwin']for r in chosen)),ran=int(any(r['freshRun']for r in chosen)),net=avg(r['net']for r in chosen),symbols=' '.join(r['symbol']for r in chosen),winners=' '.join(r['symbol']for r in chosen if r['freshwin'])))
save('picks',detail);save('weeks',weeks)
print('baseline checks',checks,'incomplete by mode/n',Counter((r['mode'],r['n'])for r in detail if not r['complete']))
def groups(rows):
 g=defaultdict(list)
 for r in rows:
  for seg in ['all',*(['bull','bull-'+r['year']]if r['bull']else ['other'])]:g[r['mode'],r['n'],seg,r['arm']].append(r)
 return g
wg=groups(weeks);dg=groups(detail);summary=[]
for (mode,n,seg,k),ws in wg.items():
 rows=dg[mode,n,seg,k]
 out=dict(mode=mode,n=n,segment=seg,arm=k,weeks=len(ws),shown=sum(bool(r['selected'])for r in ws),won=sum(r['success']for r in ws),ranWeeks=sum(r['ran']for r in ws),count=len(rows),unique=len({r['symbol'] for r in rows}),first=sum(r['first']for r in rows),firstwins=sum(r['first']*r['freshwin']for r in rows),**{f:sum(r[f]for r in rows)for f in ['complete','fresh','freshwin','hit','run','freshRun','roundtrip']},**{f:avg(r[f]for r in rows)for f in ['net','beat','high','low']})
 summary.append(out)
 if n==21 and seg=='bull':print(k,*(out[y]for y in ('weeks','shown','won','count','fresh','freshwin','hit','ranWeeks','net','beat')))
save('summary',summary)
deltas=[]
for mode,left,right in [('full','previous',k) for k in ('D2price','lag','skip','random','momentum','rotate')]+[('pairs','G13','D2'),('pairs','G131','D21'),('pairs','D2raw','D2'),('pairs','G13news','D2news')]:
 for n in (5,21,63):
  A=wg[mode,n,'all',left];B=wg[mode,n,'all',right];N=len(A)
  assert [r['day']for r in A]==[r['day']for r in B]
  dif=[b['success']-a['success'] if a['bull']else None for a,b in zip(A,B)]
  better=dif.count(1);worse=dif.count(-1);m=better+worse
  p=min(1,2*sum(math.comb(m,j)for j in range(min(better,worse)+1))/2**m)
  lo=hi=None
  if mode=='full' and n==21:
   rng=random.Random(1299);dist=[]
   for _ in range(10000):
    starts=[rng.randrange(N) for _ in range((N+4)//5)]
    dist.append(avg([dif[(i+j)%N]for i in starts for j in range(5)][:N]))
   dist.sort();lo,hi=dist[249],dist[9749]
  deltas.append(dict(mode=mode,n=n,old=left,new=right,bull=sum(v!=None for v in dif),both=sum(a['bull']*a['success']*b['success']for a,b in zip(A,B)),better=better,worse=worse,difference=avg(dif),lo=lo,hi=hi,paired_p=p if mode=='pairs'else None))
save('comparison',deltas)
assert checks==960
