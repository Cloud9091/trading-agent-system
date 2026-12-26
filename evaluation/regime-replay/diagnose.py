"""Separate established winners from first recognition and measure interim runs."""
from score import paths
from common import *
import random
def run():
 cov=meta();dates,o,c,vol=paths();selected=defaultdict(set)
 picks=[];groups=defaultdict(list);weekgroups=[];stockdates={}
 for line in open('orders.jsonl'):
  z=json.loads(line);w=z['week'];d=z['day']
  if not w:continue
  i=dates.index(d);a=i+1;b=i+21
  if b>=len(o):continue
  obs=w['companies'];old=ranks({x:k['r21'] for x,k in obs.items()})
  r={x:c[b][x]/o[a][x]-1 for x in obs if x in o[a]and x in c[b]}
  benchmark=c[b]['M']/o[a]['M']-1
  act=Counter()
  for m in vol[a:b+1]:act.update(m)
  rel={x:act[x]/21/max(1,obs[x]['v20']) for x in r};center=st.median(rel.values())
  fwd=ranks(r);seg='bull'if z['market']in ('bull','heat')else 'other'
  comp={}
  for x in r:
   rec=obs[x];sec=rec['s'];ex=r[x]-benchmark
   pop=fwd[x]<=.2*len(r)and r[x]>max(0,benchmark) and rel[x]>=1.25*center
   path=[(j,c[j][x]/o[a][x]-1)for j in range(a,b+1)if x in c[j]]
   hi=max(u for j,u in path)
   ten=next((j for j,u in path if u>=.10),None)
   minor=cov[x]['class']in ('small','mid')
   lag=bool(sec)and rec['r21']<w['metrics'][sec]['r21']
   fresh=old[x]>.2*len(obs)
   comp[x]=dict(symbol=cov[x]['symbol'],sector=sec,kind=cov[x]['class'],minor=int(minor),lag=int(lag),prior=rec['r21'],fresh=int(fresh),under=int(fresh and lag),prior_rank=old[x],hit=int(pop),freshwin=int(fresh and pop),newlag=int(fresh and lag and pop),beat=ex,trade=rel[x]/center,max21=hi,run=int(ten!=None),roundtrip=int(ten!=None and r[x]<=0),first10=dates[ten]if ten!=None else '',net=r[x])
  for k,ids in {**w['stocks'],'pool':list(r)}.items():
   live=[{**comp[x],'first':int(x not in selected[k])}for x in ids if x in r]
   selected[k].update(ids)
   if k!='pool':picks.extend(dict(day=d,state=z['market'],policy=k,fill=dates[a],until=dates[b],**u)for u in live)
   for field in ('all','fresh','under','lag','first','minor'):
    chosen=[u for u in live if field=='all'or u[field]]
    for phase in ('all',seg,period(d)):
     groups[(phase,k,field)].extend(chosen)
   weekgroups.append(dict(day=d,state=seg,policy=k,**{f:avg([u[f]for u in live])for f in ('freshwin','newlag','hit','run','beat')}))
 write('candidates',picks)
 out=[]
 for (phase,k,g),rows in groups.items():
  if not rows:continue
  out.append(dict(group=phase,method=k,subset=g,count=len(rows),distinct=len({x['symbol'] for x in rows}),names_hit=len({x['symbol']for x in rows if x['hit']}),**{f:avg([x[f]for x in rows])for f in ('hit','freshwin','newlag','beat','minor','run','roundtrip','net')}))
 write('subgroups',out)
 table=[];rng=random.Random(223)
 for group in ('all','bull'):
  for key in ('freshwin','newlag','hit','beat'):
   for second in ('pool','momentum','rotate'):
    aa=[z for z in weekgroups if z['policy']=='previous'];bb=[z for z in weekgroups if z['policy']==second]
    diff=[a[key]-b[key] if group=='all' or a['state']==group else None for a,b in zip(aa,bb)]
    n=len(diff);vals=[]
    for _ in range(3000):
     base=[rng.randrange(n)for i in range((n+4)//5)]
     rep=[diff[(k+l)%n]for k in base for l in range(5)][:n]
     vals.append(avg([v for v in rep if v!=None]))
    vals.sort();table.append(dict(group=group,metric=key,method='previous',reference=second,delta=avg([x for x in diff if x!=None]),lo=vals[74],hi=vals[2924]))
 write('subgroups_ci',table)
 # Non-overlapping 5-session intervals starting at the first close, using information from that close only.
 nav=defaultdict(dict)
 for r in read('nav'):nav[r['book'],r['rule']][r['day']]=r
 accounts={s:nav['previous',s]for s in ('hold','hard','hardLocal','market','combined','probe','trend','hardFixed','event')}
 states={z['day']:z for z in load_json('states')}
 aggregates=defaultdict(list);weekly=[]
 for i in range(0,len(dates)-5,5):
  d=dates[i];last=dates[i+5];state=states[d]['state']
  def value(v):return float(v[last]['nav'])/float(v[d]['nav'])-1
  spy=value(nav['spy','hold'])
  for name,acct in accounts.items():
   net=value(acct);w=float(acct[dates[i+1]]['weight'])
   row=dict(day=d,state=state,rule=name,spy=spy,net=net,weight=w,delta=net-value(accounts['hold']))
   weekly.append(row)
   for group in (state,'offense'if state in ('bull','heat')else 'rest','up'if spy>0 else 'down'):
    aggregates[name,group].append(row)
 write('weekly',weekly)
 write('phases',[dict(rule=s,group=g,n=len(rows),**{m:avg([a[m]for a in rows])for m in ('spy','net','weight','delta')})for (s,g),rows in aggregates.items()])
if __name__=='__main__':run()
