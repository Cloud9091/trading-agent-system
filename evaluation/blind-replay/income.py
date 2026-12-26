from broker import *
import datetime as dt
sys.path.insert(0,'../swing-replay-2y')
from sec import series,mapping,H
def run():
 m=mapping();d=defaultdict(list);cut=dt.date.fromisoformat
 for r in meta.values():
  s=r['symbol']
  if not int(r['sec'])or s not in m:continue
  a,ref,fact,_=m[s]
  if not fact:continue
  for _,filed,kind,end,val,field,acc in series(s,json.load(gzip.open(H/fact)),json.load(gzip.open(H/ref))):
   if kind=='income':d[s].append((end,filed,val,acc))
 a=[]
 for r in csv.DictReader(open('entries.csv')):
  if r['strategy']!='story'or not r['ex21']:continue
  s=r['symbol'];day=r['decision']
  p=max((q for q in d[s] if q[1]<=day and (cut(day)-cut(q[0])).days<=210),default=None)
  a.append(dict(day=day,symbol=s,ex21=r['ex21'],status=('loss'if p[2]<0 else 'profit')if p else 'unknown',period=p[0]if p else '',filed=p[1]if p else '',accession=p[3]if p else ''))
 save('income',a)
 for z in ('profit','loss','unknown'):
  sample=[r for r in a if r['status']==z]
  if sample:print(z,len(sample),len(set(r['symbol']for r in sample)),st.fmean(float(r['ex21'])for r in sample))
if __name__=='__main__':run()
