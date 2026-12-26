from broker import *
from hashlib import sha256
from run import encode
import datetime as dt
def read(x):return list(csv.DictReader(open(x+'.csv')))
def stats(z):return round(100*z,3)
def check():
 chain=b'';n=0;dates=[];log=[]
 with open('orders.jsonl','rb')as f,open('prefix.jsonl','rb')as q, gzip.open('tape.gz','rt')as tape:
  for line in tape:
   d,p,_=json.loads(line);r=f.readline();day,ck,v=json.loads(r);assert day==d
   if d<='2025-05-30':assert r==q.readline();n+=1
   chain=sha256(chain+encode(p)+encode(v)).digest();assert ck==chain.hex()
   if not p['live']:continue
   dates.append(d)
   if 'picks'in v:
    assert all(len(set(a))==10 and set(a)<=set(v['eligible'])for a in v['picks'].values())
   log.append(dict(day=d,bar=int(bool(p['spy'])),prices=len(p['rows']),titles=len(p['news']),sec=len(p['filings']),buy_reports=len(p['buyers']),candidates=len(v.get('eligible',[])),hot=' '.join(i[0]for i in v['hot'][:3]),phase=ck))
  assert not q.readline() and not f.readline() and len(dates)==len(set(dates))==730
 save('calendar',log)
 print('chain and truncated prefix',n,chain.hex(),'live',len(log),{k:sum(r[k]for r in log)for k in ['bar','titles','sec','buy_reports']})
 assert all(r['decision']<r['fill']for r in read('entries')if r['fill'])
 # The overnight gap belongs to the old holdings. A new position cannot collect that gap.
 q=Account(0);q.next=(['test'],1)
 assert abs(q.execute({'test':[1.8,2.]})['nav']-90)<1e-8
 q.next=([],0);assert abs(q.execute({'test':[.50,.80]})['nav']-72)<1e-8
 q=Account(.002);q.next=(['x'],1);q.execute({'x':[1,1]});q.next=([],0)
 assert abs(q.execute({'x':[1,1]})['nav']-100*.998/1.002)<1e-8
 print('gap, fees, eligibility, delay ok')
 a=read('nav');b=read('slow_nav')
 assert len(a)==len(b)==501
 for r,s in zip(a,b):
  assert r['day']==s['day']
  for k in ['story','chips']:
   for old,new in [('none','none'),('joint','auto'),('link','earlyLink')]:
    assert abs(float(r[k+'_'+old])-float(s[k+'_5_'+new]))<1e-6
 print('two portfolio loops agree')
 cases=read('case_ledger')
 assert all(r['weight']=='0.0'for r in cases if r['account']=='story_link'and '2025-01-27'<=r['day']<'2025-02-06')
 assert all(float(r['weight'])>.99 for r in cases if r['account']=='story_joint'and r['day']=='2025-01-27')
def transitions():
 nav=read('nav');trace=read('slow_nav');actions=read('actions');days=[x['day']for x in nav]
 frames=[];timeline=[];group=[];bars=[]
 changes=read('slow_shifts')
 for signal in changes:
  for i,d in enumerate(days):
   if d>signal['day']:break
  else:continue
  timeline.append([i,signal])
 for i,(d,v,u,t)in enumerate(r for r in stream()if 'sector'in r[1]):
  assert d==days[i]
  if i%5==0:group=v['chips']
  bars.append((t,v))
 # Gap/overnight indices from actual no-exit comparator weights, before the day's turnover.
 chips=Account();spy=Account();gap=[];sgap=[];account=Account();agap=[]
 for i,(t,v)in enumerate(bars):
  gap.append(chips.execute(t)['old_gap']);sgap.append(spy.execute(t)['old_gap']);agap.append(account.execute(t)['old_gap'])
  if 'picks'in v:
   chips.next=(v['chips'],1);account.next=(v['picks']['story'],1)
  if i==0:spy.next=(['M'],1)
  assert abs(chips.nav-float(nav[i]['chips_none']))<1e-6
 for i,signal in timeline:
  for n in (5,21,63):
   if not i or i+n>len(days):continue
   j=i+n-1;anchor=lambda k,g:float(nav[i-1][k])*(1+g[i])
   start=anchor('chips_none',gap)
   ret=float(nav[j]['chips_none'])/start-1
   spyret=float(nav[j]['SPY_none'])/anchor('SPY_none',sgap)-1
   worst=min(float(r['chips_none'])/start-1 for r in nav[i:j+1])
   port=float(nav[j]['story_none'])/anchor('story_none',agap)-1
   frames.append(dict(**signal,open=days[i],n=n,end=days[j],sector=ret,market=spyret,excess=ret-spyret,worst=worst,book=port))
 save('timing',frames)
 for k in ['auto','earlyLink','link','price','case']:
  for s in ('0','1'):
   z=[r for r in frames if r['strategy']==k and r['n']==21 and r['state']==s]
   print(k,s,'N',len(z),'lag',sum(r['excess']<0 for r in z),'negative',sum(r['sector']<0 for r in z),'worst<=-10%',sum(r['worst']<=-.1 for r in z),'mean',stats(st.mean(r['sector']for r in z)),stats(st.mean(r['excess']for r in z)))
   if z:print('  ',z[0]['open'],z[0]['end'],*[stats(z[0][k])for k in ('sector','market','worst','book')])
 # Full path, including loss before the initial sell order and forgone rebound while out.
 paths=[]
 i=days.index('2025-01-24')
 for j in range(i,days.index('2025-08-15')+1):
  r=dict(day=days[j])
  for k in ['story','chips']:
   for z in ['none','joint','link','case','cash']:
    name=k+'_'+z;r[name]=float(nav[j][name])/float(nav[i][name])-1
   for z in ('link','case','price'):
    name=k+'_5_'+z;r[name]=float(trace[j][name])/float(trace[i][name])-1
  r['SPY']=float(nav[j]['SPY_none'])/float(nav[i]['SPY_none'])-1
  paths.append(r)
 save('path',paths)
 for r in paths:
  if r['day']in ('2025-01-27','2025-02-26','2025-04-08','2025-05-07','2025-06-06'):
   print(r['day'],*[stats(r[k])for k in ('chips_none','chips_5_link','story_none','story_5_link','SPY')])
def selection():
 rows=[r for r in read('entries')if r['strategy']=='story'and r['ex21']]
 for tag,test in [('all',lambda r:True),('lag',lambda r:float(r['r21'])<float(r['peer21'])),('outed',lambda r:r['size']in ('mid','small','other'))]:
  a=[r for r in rows if test(r)];e=sorted(float(r['ex21'])for r in a)
  print(tag,len(a),'beat5pp',sum(k>.05 for k in e),'lose5pp',sum(k<-.05 for k in e),'drop top 1%',stats(st.fmean(e[:-max(1,len(e)//100)])))
 print('first-last',read('weekly')[0]['day'],read('weekly')[-1]['day'])
 print('chips',len(next(v['chips']for _,v,_,_ in stream()if 'chips'in v)))
if __name__=='__main__':check();selection();transitions()
