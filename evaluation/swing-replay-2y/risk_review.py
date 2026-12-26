from features import *
from check import read as saved
from backtest import metrics
F,L,*_=makedata()
source=saved('phase_nav')
prices={r['date']:r for r in source}
risks=[]
for i in range(first,last+1):
 j=i-1
 groups_bad=[g for g,ss in groups.items() if avg([ret(s,j,1)for s in ss])<=-.07]
 breadth=F[i][2]
 tentative=len(groups_bad)>=2
 risks.append([cal[j],cal[i],F[i][1],tentative,' '.join(groups_bad),100*ret('SPY',j,1),breadth])
out('risk_days','day next_session broad concurrent groups spy_pct breadth_down',risks)
records=[]
# Additional counterfactual stress overlay on original combined returns. It cannot undo a realized gap.
for arm in ['early','profit','pull','spread']:
 for alg in ['none','broad','plus']:
  for floor in ([.5,0] if alg!='none' else [1.]):
   for part,lo,hi in [('full',first,last),('y2',cut,last)]:
    nav=[1.];w=1.;hold=0;exps=[];closures=0
    for i in range(lo,hi+1):
     hit=(risks[i-first][2]or (alg=='plus'and risks[i-first][3])) and alg!='none'
     if hit:
      if hold==0:closures+=1
      hold=5
     elif hold>0:
      if hold>1 or ret('SPY',i-1,5)>0:hold-=1
     p=float(prices[cal[i]][arm]);p0=float(prices[cal[i-1]][arm])if i>first else 1
     # Rebalance overlay notional at the NEXT close, exposure is still old during the adverse bar.
     gain=p/p0-1
     value=nav[-1]*(1+w*gain);pre=w*(1+gain)/(1+w*gain)
     target=floor if hold else 1.
     value*=1-.002*abs(target-pre);nav.append(value);exps.append(w);w=target
    z=metrics(nav,exps,0,0,0,0)
    records.append([arm,part,alg,floor,z['net'],z['mdd'],z['exposure'],closures])
out('risk_overlay','arm part mode minimum net mdd exposure triggers',records)

