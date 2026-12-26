"""Close observations and saved decisions only. Next open execution, score after freeze."""
from common import *
import os,sys
from dataclasses import dataclass
home=Path.cwd();sys.path.insert(0,str(B.resolve()))
try:
 os.chdir(B)
 from broker import Account
finally:
 os.chdir(home)
@dataclass
class Nav:
 day:str
 nav:float
 opening:float
 weight:float
 fee:float
 turnover:float

def execute(books,d,x):
 legs=[(a.nav,a.execute(x))for a in books]
 total=sum(v['nav']for _,v in legs)
 opening=[u*(1+v['old_gap'])for u,v in legs]
 return Nav(d,total/len(legs),avg(opening),1-sum(a.cash for a in books)/total,
            avg([v['fee']for _,v in legs]),sum(y*v['volume'] for y,(_,v)in zip(opening,legs))/sum(opening))

def tracks():
 data={x:quotes(x)for x in ('SPY','RSP','QQQ','IWM')}
 seq=deque(maxlen=4);partial=False
 for z in load_json('states'):
  d=z['day'];seq.append(z)
  if z['state']!='defense' or z['shock']:partial=False
  elif len(seq)==4:
   then=seq[0]['day']
   better=lambda x:data[x][d][1]>data[x][then][1]
   if better('SPY') and sum(map(better,('RSP','QQQ','IWM')))>=2 and z['vix']<seq[0]['vix']:partial=True
  z['partial']=partial
  yield z

def controls(mark,e):
 m=mark['size']
 # Scoped control completely suspends chip slots until the sector's all-clear.
 return dict(hold=(1,False),market=(m,False),trend=(mark['trend'],False),event=(e,False),
             combined=(min(m,e),False),scoped=(m,e<1),local=(1,e<1),
             hard=(.2 if mark['state']=='defense'else 1.,False),
             hardLocal=(.2 if mark['state']=='defense'else 1.,e<1),
             probe=(.6 if mark['partial']else .2 if mark['state']=='defense'else 1.,False))

def live(fee=.002):
 marks={r['day']:r for r in tracks()}
 policies=list(controls(next(iter(marks.values())),1))
 books={(s,k):[Account(fee)for j in range(12)]for s in ('previous','rotate','momentum','random')for k in policies}
 books['spy','hold']=[Account(fee)]
 result=defaultdict(list);age=-1;slates={};last={};mark=None
 with open('orders.jsonl')as f:
  for d,p,x,_,_ in orig():
   if p['spy']:mark=marks[d]
   if not p['live']:continue
   z=json.loads(next(f));assert z['day']==d and z['bar']==bool(x)
   if x:
    for key,b in books.items():result[key].append(execute(b,d,x))
   week=z['week']
   if week:
    age+=1;slates[age%12]=(week['stocks'],{i for i,v in week['companies'].items()if v['chip']})
    if not age:books['spy','hold'][0].next=(['M'],1.)
   if age<0:continue
   for k,(scale,pause)in controls(mark,z['event']).items():
    change=(scale,pause)!=last.get(k,(1,False));last[k]=(scale,pause)
    if not change and not week:continue
    for j in slates if change else [age%12]:
     slate,chips=slates[j]
     for s,ids in slate.items():
      if not chips.intersection(ids) and k in ('scoped','local','hardLocal') and not (week and j==age%12) and scale==getattr(books[s,k][j],'prior',None):continue
      targets=[x for x in ids if not(pause and x in chips)]
      acct=books[s,k][j];acct.next=(targets,scale*len(targets)/len(ids));acct.prior=scale
  assert not f.read()
 unpriced={k:sorted(set().union(*(b.missing for b in arr)))for k,arr in books.items()}
 return result,unpriced
def matched(hold,ref):
 # Hindsight attribution only. One initial mix, uninvested balance stays in cash.
 target=avg([x.weight for x in ref])
 low=0.;hi=1.
 for _ in range(45):
  a=(low+hi)/2
  if avg([a*x.nav*x.weight/(a*x.nav+100*(1-a))for x in hold])<target:low=a
  else:hi=a
 out=[]
 for x in hold:
  mix=lambda y:a*y+(1-a)*100
  out.append(Nav(x.day,mix(x.nav),mix(x.opening),a*x.nav*x.weight/mix(x.nav),x.fee*a,x.turnover*x.opening*a/mix(x.opening)))
 assert abs(avg([x.weight for x in out])-target)<1e-8
 return out
def metric(series):
 cutat=next(i for i,x in enumerate(series['spy','hold'])if x.day>cut)
 summaries=[];episodes=[];windows=[]
 labels={r['day']:r for r in read('outcomes')}
 alerts={r['day']for r in read('warnings')if r['period']=='recent'and r['rule']=='alert'and r['drop']=='0'}
 days=[x.day for x in series['spy','hold']]
 for (s,k),v in series.items():
  base=series[s,'hold'];spy=series['spy','hold']
  for group,l,r in [('all',0,len(v)),('y1',0,cutat),('y2',cutat,len(v))]:
   a=v[l:r];before=v[l-1].nav if l else 100
   def weeks(b):return [b[i+4].nav/b[i-1].nav-1 for i in range(max(1,l),r-4,5)]
   w,bench,full=map(weeks,(v,spy,base))
   def part(up):
    sel=[i for i,b in enumerate(bench)if (b>0)==up]
    return sum(w[i]for i in sel)/sum(bench[i]for i in sel)
   def evaluate(mode):
    stats=[]
    for i in range(l,r-21):
     d=days[i];y=labels[d]
     if not (d in alerts if mode=='false' else y[mode]=='True'):continue
     assert y['until']==days[i+21]
     stats.append(v[i+21].nav/v[i+1].opening-1)
    return avg(stats)
   summaries.append(dict(book=s,rule=k,group=group,ret=a[-1].nav/before-1,dd=mdd([before]+[u.nav for u in a]),weight=avg([u.weight for u in a]),fees=sum(u.fee for u in a),turn=sum(u.turnover for u in a),rise=part(True),fall=part(False),chance=evaluate('upside'),risk=evaluate('drop'),false_alert=evaluate('false')))
  for ep in read('episodes'):
   if ep['period']!='recent':continue
   i,j,t=[days.index(ep[h])for h in ('peak','threshold','trough')]
   a=next((u for u in range(max(0,i-10),j)if labels[days[u]]['alert']=='True'),None)
   episodes.append(dict(book=s,rule=k,peak=days[i],breach=days[j],trough=days[t],before=avg([x.weight for x in v[max(0,i-9):i+1]]),peak_weight=v[i].weight,last_weight=v[j-1].weight,weight=v[j].weight,
        active_days=sum(labels[days[u]]['alert']=='True'for u in range(max(0,j-10),j)),last_alert=labels[days[j-1]]['alert'],pre=v[j].nav/v[i].nav-1,total=v[t].nav/v[i].nav-1,
        rebound_5=v[t+5].nav/v[t].nav-1 if t+5<len(v)else '',rebound_21=v[t+21].nav/v[t].nav-1 if t+21<len(v)else ''))
  for rec in read('warnings'):
   if rec['period']!='recent'or rec['rule']!='alert':continue
   i=days.index(rec['day'])
   windows.append(dict(book=s,rule=k,signal=rec['day'],fill=days[i+1],until=days[i+21],drop=rec['drop'],opportunity=rec['opportunity'],net=v[i+21].nav/v[i+1].opening-1,delta=v[i+21].nav/v[i+1].opening-base[i+21].nav/base[i+1].opening))
 return summaries,episodes,windows
def run(fee=.002):
 books,missing=live(fee)
 for s,k in list(books):
  if k in ('market','combined','trend','scoped','hard','probe','hardLocal'):
   books[s,k+'Fixed']=matched(books[s,'hold'],books[s,k])
 print(fee,'unpriced',[(k,a) for k,a in missing.items() if a])
 if fee==.002:
  old=read(N/'nav')
  for s,k,name in [('previous','hold','swing_hold'),('previous','event','swing_blend'),('spy','hold','spy')]:
   assert len(books[s,k])==len(old)==501
   assert all(a.day==b['day']and abs(a.nav-float(b[name]))<1e-7 for a,b in zip(books[s,k],old))
  write('nav',(dict(book=s,rule=k,**vars(z))for (s,k),v in books.items()for z in v))
 out,ev,w=metric(books)
 if fee==.002:
  write('episodes_account',ev);write('false_cost',w);write('portfolio',out)
 else:write('cost_stress',out)
if __name__=='__main__':run();run(.005)
