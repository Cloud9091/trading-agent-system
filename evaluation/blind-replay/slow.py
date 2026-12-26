from broker import *
from math import prod
from collections import deque
class Trend:
 def __init__(self):self.spy=[1];self.chips=[];self.flag=dict(case=1,price=1,link=1)
 def observe(self,v,u,spy):
  if u['trigger']:self.flag['link']=0
  if 'sector'not in v:return
  self.spy.append(self.spy[-1]*spy);self.chips.append(1+v['sector'])
  green=len(self.spy)>=50 and self.spy[-1]>st.fmean(self.spy[-50:]) and prod(self.chips[-21:])>max(1,self.spy[-1]/self.spy[-22])and v['up']>=.50
  if green:
   self.flag['case']=self.flag['price']=1
   if not u['links']:self.flag['link']=1
  if v['fall']:self.flag['price']=0
  if self.last==1 and v['hold_cash']==0:self.flag['case']=0
  self.last=v['hold_cash']
 last=1
def run():
 modes=['story','filing','follower','random','strong','pool','connected']
 options=['none','link','price','case','earlyLink','auto','fee50','fee0']
 wallets={}
 for n in [1,4,12]:
  for m in modes+(['chips'] if n==1 else []):
   for opt in options if m in ('story','chips')else ['none']:
    wallets[n,m,opt]=[Account(.005 if opt=='fee50'else 0 if opt=='fee0'else .002) for _ in range(n)]
 track=defaultdict(list);cohorts=defaultdict(dict);shifts=[];states={};i=-1
 watch=Trend();dates=[];positions=[]
 for d,v,u,t in stream():
  bar='sector'in v
  if bar:
   dates.append(d)
   for key,sub in wallets.items():
    res=[a.execute(t)for a in sub]
    track[key].append(dict(day=d,**{k:st.fmean(z[k]for z in res)for k in res[0]}))
  watch.observe(v,u,t['M'][0]if bar else None)
  if 'picks'in v:
   i+=1
   picks={**v['picks'],'pool':list(v['eligible']),'chips':v['chips']}
   picks['connected']=[x for x in picks['story']if v['scores'][x]['features'][-1]>0]
   for n in [1,4,12]:cohorts[n][i%n]=picks
  if i<0:continue
  for opt in options:
   if opt=='earlyLink':frac=u['link_exit']
   elif opt=='auto'and not bar:continue
   elif opt=='auto':frac=int(not v['off']['joint'])
   else:frac=watch.flag.get(opt,1)
   change=frac!=states.get(opt,1)
   if change:shifts.append(dict(day=d,strategy=opt,state=frac))
   states[opt]=frac
   if not change and 'picks'not in v:continue
   for (n,m,k),sub in wallets.items():
    if k!=opt:continue
    for j in cohorts[n] if change else [i%n]:
     pick=cohorts[n][j][m]
     sub[j].next=(pick,frac*(len(pick)/10 if m=='connected'else 1))
 save('slow_shifts',shifts)
 tab=[];when=next(i for i,d in enumerate(dates)if d>'2025-12-24')
 for (n,m,k),ls in track.items():
  for code,i,j in [('all',0,len(ls)),('y1',0,when),('y2',when,len(ls))]:
   tab.append(dict(hold=n*5,mode=m,risk=k,period=code,**metric(ls[i:j],ls[i-1]['nav']if i else 100.)))
 save('rotation',tab)
 save('slow_nav',[dict(day=d,**{f'{m}_{n*5}_{k}':ls[i]['nav'] for (n,m,k),ls in track.items()})for i,d in enumerate(dates)])
if __name__=='__main__':run()
