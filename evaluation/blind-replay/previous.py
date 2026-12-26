"""Old pullback ranking transplanted to same online universe. No old ticker map."""
from broker import *
from engine import ret,clip,avg
def decide():
 hist=defaultdict(list);last={};market=[1.];themes=deque(maxlen=35);docs=defaultdict(dict);idx=0
 from itertools import islice
 with gzip.open('tape.gz','rt')as raw,open('orders.jsonl')as inp,open('pull.jsonl','w')as out:
  for line,order in zip(raw,inp):
   d,p,_=json.loads(line);d0,_,v=json.loads(order);assert d==d0
   idx+=int(bool(p['spy']))
   for x,t in p['filings']:docs[x][t]=idx
   themes.append(p['flow'])
   if not p['spy']:continue
   market.append(market[-1]*p['spy']);events=defaultdict(float);grp={};base={};neg={}
   for x,_,ind,ch,route,k,vol in p['rows']:
    ls=hist[x]
    if last.get(x)!=idx-1:ls.clear()
    ls.append(ls[-1]*k if ls else 1.);last[x]=idx
    if x not in v.get('eligible',{}):continue
    g=grp[x]=ind or x
    pos=bad=0
    for t,i in docs[x].items():
     age=idx-i
     if age>10:continue
     decay=(11-age)/11
     if t in ('listing','default','issue','termination','supply'):bad=max(bad,decay);continue
     m={'agreement':1.,'acquisition':.75,'earnings':1.,'report':.65,'disclosure':.5,'other-event':.45,'owner':.8,'restructuring':.35}.get(t,0)
     n=min(3,age+1)
     pos=max(pos,m*decay*max(0,min(1,.35+(ret(ls,n)-ret(market,n))/.08)))
    a=list(themes)
    pressure=max([clip((sum(z[i]for z in a[-7:])-sum(z[i]for z in a[:-7])/4)/4)for i in route]or[0])
    events[g]=max(events[g],pos,pressure)
    draw=ls[-1]/max(ls[-21:])-1
    if ret(ls,63)>.03 and -.30<draw<-.04:
     base[x]=.60*clip(ret(ls,63)/.35)+.5*clip(-draw/.2)+.35*clip(ret(ls,3)/.06)-bad
   if 'picks'not in v:continue
   selected={}
   for style in ('pull','plain'):
    keys=[x for x in base if events[grp[x]]>=.25 or style=='plain']
    flat=sorted(keys,key=lambda x:(base[x]+(.8*events[grp[x]]if style=='pull'else 0),x),reverse=True)
    items=[];count=Counter()
    for x in flat:
     if count[grp[x]]>=2:continue
     count[grp[x]]+=1;items.append(x)
     if len(items)>=10:break
    selected[style]=items
   print(json.dumps([d,selected]),file=out,flush=True)
def execute():
 cohorts=iter(map(json.loads,open('pull.jsonl')));books={(s,n):[Account()for _ in range(n)]for s in ('pull','plain')for n in (1,4,12)}
 tr=defaultdict(list);i=-1
 for d,v,u,t in stream():
  if 'chips' not in v:continue
  for key,sub in books.items():
   a=[acc.execute(t)for acc in sub];tr[key].append(dict(day=d,**{k:st.fmean(z[k]for z in a)for k in a[0]}))
  if 'picks'in v:
   i+=1;day,p=next(cohorts);assert day==d
   for (s,n),l in books.items():l[i%n].next=(p[s],len(p[s])/10)
 save('pull_results',[dict(strategy=m,hold=5*n,**metric(a),missing=' '.join(set(name(x)for acc in books[m,n]for x in acc.missing)))for (m,n),a in tr.items()])
if __name__=='__main__':
 from collections import deque
 decide();execute()
