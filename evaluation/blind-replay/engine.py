"""Online decision process. No filenames, timestamps, universe list or labels."""
import sys,json,re,hashlib
from collections import defaultdict,deque,Counter
from math import prod
def avg(v):return sum(v)/len(v) if v else 0.
def clip(x):return max(-1.,min(1.,x))
def rankhash(x,n):return hashlib.sha256((str(n)+'|'+x).encode()).hexdigest()
def ret(ls,n):return ls[-1]/ls[-n-1]-1
danger=re.compile(r'cheap|cost|efficien|disrupt|threat|replace|fear|shock|rout\b|plung|sell.off|crash|panic|low(er)? price|fewer (gpu|chip)|less (compute|power)|wipe[sd] out|open.source',re.I)
ignore=set('about after again against already america american around being best better billion build building built business could every first from future getting google great have help here into just like make making model models more much next only other over people power release research should show some start than that their them there these they this using want what when where which will with without world would year your'.split())
def topics(news):
 a,b=Counter(),Counter()
 for h in news:
  tokens=set(re.findall(r'\b[a-z][a-z0-9]{4,}\b',h.lower()))-ignore
  a.update(tokens)
  if danger.search(h):b.update(tokens)
 return a,b
def emerging(buf):
 now,past,meaning=Counter(),Counter(),Counter()
 for i,(a,b)in enumerate(reversed(buf)):
  if i<7:now.update(a);meaning.update(b)
  else:past.update(a)
 return sorted(((s,v,past[s],meaning[s])for s,v in now.items()if v>=4 and v*4>=3*past[s]and meaning[s]),key=lambda z:(-z[3],-z[1],z[0]))
class Strategy:
 def __init__(self):
  self.series={};self.market=[1];self.n=-1;self.index=0
  self.topics=deque(maxlen=35);self.flow=deque(maxlen=35);self.events=defaultdict(dict)
  self.track=[];self.alarms={k:False for k in ('price','joint','spent','early')};self.customer={}
 def choose(self,now):
  obs={};by=defaultdict(list);wide=defaultdict(list)
  for x,sec,ind,ch,route,k,v in now:
   _,ls,vol=self.series[x]
   if len(ls)<64 or avg(vol[-21:-1])<5000000:continue
   obs[x]=[sec,ind,route,ret(ls,5),ret(ls,21),ret(ls,63),avg(vol[-3:])/max(1,avg(vol[-23:-3]))]
   if ind:by[ind].append(x)
   if sec:wide[sec].append(x)
  pools={};rows={}
  for x,(sec,ind,route,r5,r21,r63,v)in obs.items():
   peers=by[ind] if len(by[ind])>=4 else wide[sec] if len(wide[sec])>=4 else []
   key=ind if peers is by[ind] else sec if peers else 'all'
   group=ind or x
   if key not in pools:
    pools[key]=[avg([obs[a][i] for a in peers])for i in (3,4)] if peers else [ret(self.market,n) for n in (5,21)]
   p5,p21=pools[key]
   if peers:
    p5,p21=((p*len(peers)-r)/(len(peers)-1)for p,r in ((p5,r5),(p21,r21)))
   market=ret(self.market,21)
   # A follower should trail peers but still be starting to recover.
   leader=clip((p21-market)/.09)
   lag=1-min(2,abs((p21-r21)-.06)/.09)
   turn=clip((r5-p5)/.06)
   volume=clip((v-1)/1.)
   core=1.2*leader+lag+.8*turn+.5*volume
   events=sorted(k for k,t in self.events[x].items() if self.index-t<=5)
   news=any(t in events for t in ('earnings','agreement','acquisition','report','disclosure','other-event'))
   filed=(.8*turn+.3*volume if news else 0)-.6*bool(set(events)&{'issue','default','listing','termination'})
   a=list(self.flow)
   pressure=max([clip((sum(z[i]for z in a[-7:])-sum(z[i]for z in a[:-7])/4)/4)for i in route]or[0])
   rows[x]=dict(random=rankhash(x,self.n),strong=r63,follower=core,filing=core+filed,story=core+filed+.8*pressure,
     group=group,peer=key,features=[r5,p5,r21,p21,r63,v,events,pressure])
  picks={}
  for mode in ['random','strong','follower','filing','story']:
   chosen=[];counts=Counter()
   for x in sorted(rows,key=lambda x:(rows[x][mode],x),reverse=True):
    g=rows[x]['group']
    if counts[g]<2:chosen.append(x);counts[g]+=1
    if len(chosen)==10:break
   picks[mode]=chosen
  return dict(picks=picks,eligible={x:v['peer'] for x,v in rows.items()},scores={x:rows[x] for x in sorted(set(sum(picks.values(),[])))})
 def step(self,p):
  self.topics.append(topics(p['news']));self.flow.append(p['flow'])
  self.index+=bool(p['spy'])
  for x,t in p['filings']:self.events[x][t]=self.index
  for b,r in p['buyers']:self.customer[b]=r
  hot=emerging(self.topics) if p['live']else []
  res={'hot':hot}
  if not p['spy']:return res
  self.market.append(self.market[-1]*p['spy'])
  chip={}
  for x,sec,ind,ch,route,k,v in p['rows']:
   last,ls,vol=self.series.get(x,(None,[],[]))
   if last!=self.index-1:ls=[];vol=[]
   if ch and ls:chip[x]=k-1
   ls.append(ls[-1]*k if ls else 1.);vol.append(v)
   self.series[x]=(self.index,ls,vol)
  z=avg(list(chip.values()));up=avg([r>0 for r in chip.values()]);down=avg([r<0 for r in chip.values()])
  self.track.append(1+z)
  if not p['live']:return {}
  self.n+=1
  fall=z<=-.04 and z-(p['spy']-1)<=-.03 and down>=.60
  joint=bool(fall and hot)
  strong=prod(self.track[-3:])-1
  rebound=strong>max(0,ret(self.market,3)) and up>=.50
  # Extra, deliberately noisy benchmark: title burst without a price trigger.
  early=any(m>=2 for token,n,o,m in hot)
  if joint:self.customer.clear()
  backing=sum(r>=.20 for r in self.customer.values())
  for name,hit in [('price',fall),('joint',joint),('spent',joint),('early',early)]:
   if hit:self.alarms[name]=True
   elif self.alarms[name]and rebound and(name!='spent'or backing>=2):self.alarms[name]=False
  res.update(chips=list(chip),sector=z,up=up,down=down,three=strong,fall=fall,joint=joint,rebound=rebound,
             buyers=backing,off=dict(self.alarms))
  if self.n%5==0:res.update(self.choose(p['rows']))
  return res
if __name__=='__main__':
 s=Strategy()
 for line in sys.stdin:
  print(json.dumps(s.step(json.loads(line)),separators=(',',':')),flush=True)
