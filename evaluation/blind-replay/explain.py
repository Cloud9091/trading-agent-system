"""Inspect the already recorded candidate ranking without changing the selector."""
from broker import *
from engine import Strategy
def run():
 s=Strategy();sample=[];capture={}
 def onreturn(frame,event,result):
  if event=='return' and frame.f_code==Strategy.choose.__code__:capture['rows']=frame.f_locals['rows']
 ids={name(x):x for x in meta};t=ids['TEM']
 with gzip.open('tape.gz','rt')as f,open('orders.jsonl')as o:
  for line,record in zip(f,o):
   d,p,e=json.loads(line);dd,_,v=json.loads(record)
   if d>'2025-04-24':break
   if 'picks'not in v:s.step(p);continue
   sys.setprofile(onreturn)
   try:got=s.step(p)
   finally:sys.setprofile(None)
   assert dd==d and v['picks']==got['picks']
   rows=capture['rows']
   if t not in rows:continue
   rank=sorted(rows,key=lambda x:(rows[x]['story'],x),reverse=True).index(t)+1
   a=rows[t]['features']
   sample.append(dict(day=d,symbol='TEM',raw_rank=rank,eligible=len(rows),selected=int(t in v['picks']['story']),r5=a[0],p5=a[1],r21=a[2],p21=a[3],volume=a[5],tags=' '.join(a[6]),theme=a[7],core=rows[t]['follower'],file=rows[t]['filing'],score=rows[t]['story'],last_picked=rows[v['picks']['story'][-1]]['story']))
 save('example',sample)
if __name__=='__main__':run()
