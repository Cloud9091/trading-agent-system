import backtest as b
from features import *
import check,random
b.init()
rows=[]
for r in range(100):
 for part,lo,hi in [('full',first,last),('y2',cut,last)]:
  vs=[b.run('random',lo,hi,phase=q,seed=11000+5*r+q)[1]for q in range(5)]
  z=b.metrics([1]+[avg(v) for v in zip(*vs)],[0],0,0,0,0)
  rows.append([r,part,z['net'],z['mdd']])
out('random_blends','seed_index part net mdd',rows)
for part in ['full','y2']:
 r=sorted(x[2] for x in rows if x[1]==part);print(part,'random p05 median p95',r[4],st.median(r),r[94],flush=True)
# Descriptive paired moving-block bootstrap of one observed path. No model-selection or survivorship correction.
hist=check.read('phase_nav');bench=check.read('nav')
def daily(m):
 v=[1.]+[float(x[m])for x in (hist if m in b.arms else bench)]
 return [math.log(y/x) for x,y in zip(v,v[1:])]
output=[]
for a,bm in [('early','equal'),('profit','equal'),('spread','equal'),('profit','spread'),('early','spread'),('spread','noevent'),('pull','equal'),('early','SPY'),('profit','SPY')]:
 diff=[x-y for x,y in zip(daily(a),daily(bm))]
 for block in [21,63]:
  rand=random.Random(10578)
  n=len(diff);u=diff*2;window=[sum(u[k:k+block])for k in range(n)]
  scores=[]
  for _ in range(5000):
   v=sum(rand.choice(window)for _ in range(n//block))
   k=rand.randrange(n);v+=sum(u[k:k+n%block])
   scores.append(100*math.expm1(v))
  scores.sort();output.append([a,bm,block,100*math.expm1(sum(diff)),scores[249],scores[4749]])
out('blocks','a b len relative p05 p95',output)
