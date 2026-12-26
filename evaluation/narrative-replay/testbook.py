"""Evaluate decisions only after they are written. Reuse the previous broker and identical selection tape."""
import csv,json,statistics as st,os,sys,gzip
from pathlib import Path
from collections import defaultdict
from build import read,save,P
from decision import MODES
root=Path.cwd();sys.path.insert(0,str(P.resolve()))
try:
 os.chdir(P)
 from broker import Account,dd
finally:os.chdir(root)
def tape():
 with gzip.open(P/'tape.gz','rt')as f, open(P/'orders.jsonl')as o:
  for a,l in zip(f,o):
   d,p,t=json.loads(a);e,_,v=json.loads(l);assert d==e
   if not p['live']:continue
   picks={'sector':v.get('chips'),'weekly':v['picks']['story'],'swing':v['picks']['story']} if 'picks'in v else None
   yield d,picks,t
def compute(dec,fee=.002,modes=MODES):
 account={(s,k):[Account(fee)for _ in range(n)]for s,n in [('sector',1),('weekly',1),('swing',12)]for k in modes}
 schedules={};age=-1;logs={};missing=set();series=[];spy=Account(fee);dates=[];actions=[]
 positions={k:1. for k in modes};pending={}
 for (d,p,t),r in zip(tape(),dec):
  assert d==r['day']and bool(t)==r['bar']
  if t:
   row={'day':d};dates.append(d)
   x=spy.execute(t);row.update(spy=x['nav'],mktopen=x['nav'] if len(dates)==1 else series[-1]['spy']*(1+x['old_gap']))
   for k,b in pending.items():
    if b[0]!=b[1]:actions.append(dict(decision=b[2],open=d,rule=k,prev=b[0],target=b[1]))
   pending={}
   for (s,k),books in account.items():
    vals=[(a.nav,a.execute(t))for a in books];key=s+'_'+k
    row[key]=st.fmean(v['nav']for _,v in vals)
    row[key+'_open']=st.fmean(u*(1+v['old_gap'])for u,v in vals)
    row[key+'_weight']=st.fmean(v['weight']for _,v in vals)
   series.append(row)
  if p:
   age+=1;schedules[age%12]=p
   if not age:spy.next=(['M'],1.)
  if age<0:continue
  for k in modes:
   frac=r['state'][k];change=positions[k]!=frac
   if change:
    pending[k]=(pending.get(k,[positions[k]])[0],frac,d);positions[k]=frac
   if not change and not p:continue
   for s in ('sector','weekly','swing'):
    books=account[s,k];n=len(books)
    for j in range(min(age+1,n)) if change else [age%n]:
     books[j].next=(schedules[age%12 if n==1 else j][s],frac)
 for sub in account.values():
  for b in sub:missing.update(b.missing)
 assert len(dates)==501
 return series,actions,sorted(missing)
def stats(a,keys):
 dates=[r['day']for r in a];rows=[]
 for name,start,end in [('jan','2025-01-24','2025-01-31'),('feb','2025-01-24','2025-02-28'),('apr','2025-01-24','2025-04-30'),('may','2025-01-24','2025-05-30'),('episode','2025-01-24','2025-06-06'),('y1',dates[0],'2025-12-24'),('y2','2025-12-24',dates[-1]),('full',dates[0],dates[-1])]:
  i=dates.index(start);j=dates.index(end)
  for k in keys:
   vals=[r[k]for r in a[i:j+1]]
   port,mode=k.split('_')
   rows.append(dict(period=name,start=start,end=end,port=port,rule=mode,net=vals[-1]/vals[0]-1,mdd=dd(vals),mean_weight=st.fmean(r[k+'_weight']for r in a[i+1:j+1]),vs_hold=vals[-1]/vals[0]-a[j][port+'_hold']/a[i][port+'_hold']))
 return rows
def forward(a,changes):
 dates=[r['day']for r in a];results=[]
 for r in changes:
  i=dates.index(r['open']);change='in' if r['target']>r['prev']else 'out'
  for n in (1,5,10,21,63):
   j=i+n-1
   if j>=len(a):continue
   b=a[i];end=a[j];market=end['spy']/b['mktopen']-1
   for s in ('sector','weekly','swing'):
    k=s+'_'+r['rule'];h=s+'_hold'
    ref=end[h]/b[h+'_open']-1
    results.append(dict(**r,side=change,port=s,n=n,end=dates[j],net=end[k]/b[k+'_open']-1,underlying=ref,market=market,excess=ref-market,worst=min(v[h]/b[h+'_open']-1 for v in a[i:j+1]),account_min=min(v[k]/b[k+'_open']-1 for v in a[i:j+1])))
 return results
def main():
 dec=list(map(json.loads,open('decisions.jsonl')))
 a,c,m=compute(dec)
 keys=[s+'_'+k for s in ('sector','weekly','swing')for k in MODES]
 assert not m,m
 save('timeline',[{**{k:('|'.join(v)if isinstance(v,list)else v)for k,v in z.items()if k not in ('state','hash')},**z['state']}for z in dec])
 save('nav',a);save('transactions',c);save('returns',stats(a,keys));save('after',forward(a,c))
 prev=read('../blind-replay/slow_nav')
 mapkeys={'hold':'none','slow':'link','fast':'earlyLink'}
 for s,o in [('sector','chips_5'),('weekly','story_5'),('swing','story_60')]:
  for k,l in mapkeys.items():
   delta=max(abs(z[s+'_'+k]-float(y[o+'_'+l]))for z,y in zip(a,prev))
   print(s,k,'max difference to previous version',delta)
   assert delta<.000001
 print('verified',len(a),'bars /',len(c),'filled changes / missing',m)
if __name__=='__main__':main()
