from features import *
import backtest as b,check as c
b.init()
base=b.calc
def calc(f,arm):
 m,flt=arm.split(':')
 q=f['profit']
 if flt=='known'and q not in ('loss','profit'):return
 if flt=='noLoss'and q=='loss':return
 if flt=='positive'and q!='profit':return
 if flt=='onlyLoss'and q!='loss':return
 if flt=='noSEC' and ' | ' in f['desc'] and f['desc'].split(' | ')[1]not in ('nvidia','nasa','policy'):return
 if flt=='other' and f['source']==f['group']:return
 if flt=='same' and f['source']!=f['group']:return
 if flt=='before' and f['grank']<=4 and f['group20']>0:return
 return base(f,m)
b.calc=calc
top=co.defaultdict(list)
for r in c.read('profiles'):
 if r['part']=='full' and len(top[r['mode']])<3:top[r['mode']].append(r['symbol'])
def go(m,flt,lo,hi):
 curves=[]
 for k in range(5):
  pool=[s for s in stocks if s not in top[m]]if flt=='drop3'else stocks
  z,v,_,_=b.run(m+':'+flt,lo,hi,phase=k,pool=pool)
  curves.append(v)
 means=[avg(x) for x in zip(*curves)]
 met=b.metrics([1]+means,[0],0,0,0,0)
 return [met[k] for k in ['net','mdd','sharpe']]
rows=[]
for part,lo,hi in [('full',first,last),('y1',first,cut-1),('y2',cut,last)]:
 for m in ('early','spread','pull'):
  for flt in ['all','known','noLoss','positive','onlyLoss','drop3','before']+(['same','other']if m=='spread'else []):
   rows.append([part,m,flt,*go(m,flt,lo,hi)])
out('contrast','part arm filter net mdd sharpe',rows)
# Year 2: rolling contest. Select with only preceding 252 sessions. All reset every quarter including comparators.
b.calc=base
z=[]
for q in range(4):
 lo=cut+q*63;hi=last if q==3 else lo+62
 for m in b.arms+['SPY','equal']:
  def portfolio(a,h):
   v=[b.run(m,a,h,phase=k)[1]for k in (range(5)if m in b.arms else [0])]
   met=b.metrics([1]+[avg(x)for x in zip(*v)],[0],0,0,0,0)
   return met['net'],met['mdd']
  past,drop=portfolio(max(first,lo-252),lo-1);net,dd=portfolio(lo,hi)
  z.append([q+1,cal[lo],cal[hi],m,past+drop,net,dd])
out('walk','block start end arm prior_score net mdd',z)

