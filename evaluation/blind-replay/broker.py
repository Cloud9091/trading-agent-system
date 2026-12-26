"""No selection logic. Fill yesterday's signed targets at today's open."""
import csv,gzip,json,sys,math,statistics as st
from collections import Counter,defaultdict
from pathlib import Path
meta={r['id']:r for r in csv.DictReader(open('coverage.csv'))}
def name(x):return 'SPY' if x=='M' else meta[x]['symbol']
def save(fn,rows):
 if not rows:return
 with open(fn+'.csv','w')as h:
  w=csv.DictWriter(h,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
def stream():
 with gzip.open('tape.gz','rt')as feed,open('orders.jsonl')as orders,open('extra_orders.jsonl')as ext:
  for line,o,e in zip(feed,orders,ext):
   d,p,t=json.loads(line);dt,chain,v=json.loads(o);de,u=json.loads(e)
   assert d==dt==de
   if p['live']:yield d,v,u,t
class Account:
 def __init__(self,fee=.002,writeoff=False):
  self.pos={};self.cash=100.;self.fee=fee;self.writeoff=writeoff
  self.next=None;self.fees=0;self.missing=set();self.trades=0;self.turn=0;self.nav=100.
 def execute(self,quotes):
  before=self.nav;traded=fee=0.
  for x in list(self.pos):
   if x not in quotes:
    self.missing.add(x)
    if self.writeoff:self.pos.pop(x)
   else:self.pos[x]*=quotes[x][1]
  opening=self.cash+sum(self.pos.values())
  if self.next is not None:
   wanted,frac=self.next;self.next=None
   current={x:a for x,a in self.pos.items() if x in quotes}
   avail=self.cash+sum(current.values())
   locked=sum(self.pos.values())-sum(current.values())
   new=[x for x in wanted if x in quotes]
   for x in wanted:
    if x not in quotes:self.missing.add(x)
   size=0.
   for _ in range(6):
    size=max(0,min(avail-fee,frac*(opening-fee)-locked))/len(wanted)if wanted else 0.
    traded=sum(current.values())+size*len(new)-2*sum(min(size,current.get(x,0))for x in new)
    fee=traded*self.fee
   self.trades+=sum(abs(current.get(x,0)-(size if x in new else 0))>1e-6 for x in set(current)|set(new))
   self.cash=avail-fee-size*len(new)
   assert self.cash>=-1e-6
   self.pos={x:a for x,a in self.pos.items()if x not in current}
   if size>1e-10:self.pos.update(dict.fromkeys(new,size))
   self.fees+=fee;self.turn+=traded/opening
  for x in self.pos:
   if x in quotes:
    k,b=quotes[x];self.pos[x]*=k/b
  self.nav=self.cash+sum(self.pos.values())
  return dict(nav=self.nav,old_gap=opening/before-1,weight=1-self.cash/self.nav,fee=fee,volume=traded/opening)
def dd(a):
 peak=a[0];worst=0
 for x in a:peak=max(x,peak);worst=min(worst,x/peak-1)
 return worst
def metric(a,start=100.):
 x=[start]+[z['nav']for z in a]
 return dict(ret=x[-1]/start-1,mdd=dd(x),exposure=st.mean(z['weight']for z in a),fees=sum(z['fee']for z in a),turnover=sum(z['volume']for z in a))
def analyze():
 accounts={};track=defaultdict(list);fracs={};sets={};days=[];risk=[];detail=[];alerts=[];links=[]
 for mode in ['random','strong','follower','filing','story','pool','chips','SPY']:
  for overlay in (['none','price','joint','spent','early','link','case','case10','fast','fast10','cash','exclude']if mode in ('story','chips') else ['none']):
   accounts[mode+'_'+overlay]=Account()
  if mode not in ['SPY','chips']:
   accounts[mode+'_fee50']=Account(.005)
   accounts[mode+'_loss']=Account(writeoff=True)
 for d,v,u,t in stream():
  bar='chips'in v
  if u['trigger']:links.append(dict(day=d,word=' '.join(u['links']),evidence=json.dumps(u['links'],ensure_ascii=False)))
  if bar:
   days.append(d)
   for key,acct in accounts.items():
    z=acct.execute(t);track[key].append(dict(day=d,**z))
    if '2025-01-23'<=d<='2025-05-01'and(key.startswith('story_')or key.startswith('chips_')):
     detail.append(dict(day=d,account=key,**z,positions=' '.join(name(x)for x in acct.pos)))
   risk.append(dict(day=d,sector=v['sector'],adv=v['up'],price=int(v['fall']),joint=int(v['joint']),topics=' '.join(z[0]for z in v['hot'][:5]),buyers=v['buyers'],rebound=int(v['rebound']),price_off=v['off']['price'],joint_off=v['off']['joint'],spent_off=v['off']['spent'],case=v['case'],slow=u['case10'],text=u['link_exit']))
  if 'picks'in v:
   sets={**v['picks'],'pool':list(v['eligible']),'chips':v['chips'],'SPY':['M']}
  if not sets:continue
  for key,acct in accounts.items():
   mode,overlay=key.split('_');size=1.
   if overlay=='link':size=u['link_exit']
   elif not bar:continue
   elif overlay in v['off']:size=1.-v['off'][overlay]
   elif overlay in ('case','fast'):size=v[overlay]
   elif overlay in ('case10','fast10'):size=u[overlay]
   elif overlay=='cash':size=v['hold_cash']
   elif overlay=='exclude':size=1.-v['off']['joint']
   if 'picks'in v or size!=fracs.get(key):
    target=sets[mode]
    if overlay=='exclude'and size==0:
     target=[x for x in target if x not in v['chips']]
     acct.next=(target,len(target)/len(sets[mode]))
    elif mode!='SPY'or key not in fracs:acct.next=(target,size)
    if size!=fracs.get(key,1.):alerts.append(dict(signal=d,account=key,exposure=size))
    fracs[key]=size
 assert len(days)==501
 save('shifts',alerts);save('linked',links);save('risk',risk);save('case_ledger',detail)
 save('nav',[dict(day=d,**{k:a[i]['nav'] for k,a in track.items()})for i,d in enumerate(days)])
 metrics=[]
 split=next(i for i,d in enumerate(days)if d>'2025-12-24')
 for key,a in track.items():
  for label,i,j in [('all',0,len(days)),('y1',0,split),('y2',split,len(days))]:
   metrics.append(dict(account=key,period=label,**metric(a[i:j],a[i-1]['nav']if i else 100.),unpriced=' '.join(sorted(name(x)for x in accounts[key].missing))))
 save('summary',metrics)
 frames=[]
 for anchor in ['2025-01-24','2025-01-27']:
  i=days.index(anchor)
  for key,a in track.items():
   if not key.startswith(('story_','chips_','SPY_')):continue
   for n in [1,5,21,63,126]:
    j=days.index('2025-01-27')+n
    frames.append(dict(account=key,base=anchor,N=n,end=days[j],**metric(a[i+1:j+1],a[i]['nav'])))
 save('windows',frames)
 re=[]
 for r in alerts:
  k=r['account'];a=track[k];i=next((i for i,d in enumerate(days)if d>r['signal']),None)
  if i is None:continue
  for n in (5,21,63):
   if i+n>len(days):continue
   base=k.split('_')[0]+'_none';b=track[base]
   start=b[i-1]['nav']*(1+b[i]['old_gap']);spy=track['SPY_none']
   ret=b[i+n-1]['nav']/start-1
   market=spy[i+n-1]['nav']/(spy[i-1]['nav']*(1+spy[i]['old_gap']))-1
   re.append(dict(**r,fill=days[i],N=n,end=days[i+n-1],underlying=ret,excess=ret-market,
    worst=min(z['nav']/start-1 for z in b[i:i+n]),overlay=a[i+n-1]['nav']/(a[i-1]['nav']*(1+a[i]['old_gap']))-1))
 save('actions',re)
if __name__=='__main__':analyze()
